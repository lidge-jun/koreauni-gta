/**
 * Placements of the independent GameModule 'anam_bus_shelters': six Seoul bus shelters beside stops of campus_transit.
 *
 * The generated walking lines of nav.bin run 1.3 m behind the kerb, right where a shelter would stand. So posts, bench and panels keep to
 * the back of the pavement, and only the roof reaches forward over the people who walk past. The coordinates were searched against
 * world.json, nav.bin and the things of the other modules, then frozen here. tests/places/anam_bus_shelters.test.ts repeats the checks.
 */
import { LINES } from '../campus_transit/routes.ts';
import type { LineSpec, TransitLineId } from '../campus_transit/routes.ts';

export const MODULE_NAME = 'anam_bus_shelters';
export const MAX_DRAW_CALLS = 4;
/** Shelters are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 120;

/** Half the length of a shelter along the kerb, metres. */
export const HALF_W_M = 1.9;
/** Everything that stands on the ground lies within this distance of the middle line, metres. */
export const HALF_D_M = 0.45;
/** The roof reaches from here to here across the pavement. The front, +z, looks to the road. */
export const ROOF_BACK_M = -0.5;
export const ROOF_FRONT_M = 0.95;

export const MIN_WALL_CLEARANCE_M = 2;
export const MIN_PASSAGE_M = 1.8;
export const MIN_PROP_CLEARANCE_M = 0.8;
export const MIN_SPOT_CLEARANCE_M = 2.5;
/** From the edge of the carriageway to the roof, metres. */
export const MIN_KERB_CLEARANCE_M = 0.5;
/** Largest distance between a foot and the drawn ground, metres. */
export const MAX_FOOT_GAP_M = 0.01;
/** Raised pavement above the terrain that world.ground() reports. The same as KERB_HEIGHT in src/city/core/data.ts. */
export const PAVEMENT_LIFT_M = 0.13;

/** From this value of environment.night on the panels are lit. Below it they are off. */
export const LAMPS_ON_AT = 0.45;
export const LAMPS_FULL_AT = 0.72;

export interface ShelterSite {
  readonly id: string;
  /** Column in the atlas. Never reorder. */
  readonly index: number;
  /** Name on the header. */
  readonly name: string;
  /** Stops of campus_transit that this shelter serves. */
  readonly stops: readonly string[];
  readonly x: number;
  readonly z: number;
  /** Rotation about y in radians. The open side looks towards (sin yaw, cos yaw), across the kerb. */
  readonly yaw: number;
  /** Drawn paving above the terrain, metres. */
  readonly lift: number;
}

export const SHELTER_SITES: readonly ShelterSite[] = [
  { id: 'main_gate', index: 0, name: '고려대 정문', stops: ['central_plaza', 'ku_station'], x: 97.293, z: -85.133, yaw: 0.925, lift: PAVEMENT_LIFT_M },
  { id: 'korea_univ_station', index: 1, name: '고려대역', stops: ['ku_lyceum'], x: 160.77, z: -179.85, yaw: 1.212, lift: PAVEMENT_LIFT_M },
  { id: 'anam_station', index: 2, name: '안암역', stops: ['anam_station', 'anam_station_west'], x: -446.179, z: 201.498, yaw: 0.022, lift: PAVEMENT_LIFT_M },
  { id: 'anam_ogeori', index: 3, name: '안암역·안암오거리', stops: ['anam_ogeori'], x: -326.105, z: 481.094, yaw: 0.956, lift: PAVEMENT_LIFT_M },
  { id: 'anam_hospital', index: 4, name: '안암병원 앞', stops: ['ku_hospital'], x: -682.94, z: 209.22, yaw: 0.007, lift: PAVEMENT_LIFT_M },
  { id: 'medical_college', index: 5, name: '의과대학', stops: ['medical_college'], x: -576.499, z: -65.882, yaw: -1.373, lift: 0 },
];
export const SHELTER_COUNT = SHELTER_SITES.length;

export interface LineSign { readonly number: string; readonly kind: string; readonly colour: string }
/** Seoul colours: trunk lines blue, branch lines green. The kinds are those that the buses of campus_transit wear. */
export const LINE_SIGNS: Readonly<Record<TransitLineId, LineSign>> = {
  seoul_273: { number: '273', kind: '지선', colour: '#37B42D' },
  seoul_144: { number: '144', kind: '간선', colour: '#0052A4' },
  ku_shuttle: { number: '고대셔틀', kind: '순환', colour: '#8B0029' },
};

/** Stop names without the remark in brackets. */
export const shortName = (name: string): string => name.replace(/\(.*\)$/, '');
const stopAt = (line: LineSpec, site: ShelterSite): number => line.stops.findIndex((q) => site.stops.includes(q.id));
/** Lines that halt at this shelter. */
export const linesAt = (site: ShelterSite): readonly LineSpec[] => LINES.filter((l) => stopAt(l, site) >= 0);
/** The stops that follow this one on a line, once around. */
export function nextStops(line: LineSpec, site: ShelterSite): readonly string[] {
  const at = stopAt(line, site);
  return at < 0 ? [] : line.stops.slice(1).map((_, k) => shortName(line.stops[(at + 1 + k) % line.stops.length]!.name));
}
/** Shelters where a line halts. */
export const sheltersOf = (line: LineSpec): readonly ShelterSite[] => SHELTER_SITES.filter((s) => stopAt(line, s) >= 0);

/** 0 by day, a first dim light from LAMPS_ON_AT on, 1 from LAMPS_FULL_AT on. */
export function lampStrength(night: number): number {
  if (!(night >= LAMPS_ON_AT)) return 0;
  const t = Math.min(1, (night - LAMPS_ON_AT) / (LAMPS_FULL_AT - LAMPS_ON_AT));
  return 0.35 + 0.65 * t * t * (3 - 2 * t);
}
