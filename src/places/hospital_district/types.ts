/** What build.py writes about the district. Frame of a building: X to the right along its front, Y up from its ground floor, Z towards the viewer. */
export interface Probe { /** minX, maxX, minY, maxY, minZ, maxZ */ box: readonly number[]; at: readonly number[] }
export interface DoorSpec { /** middle of the opening on the floor */ at: readonly number[]; /** width of one leaf */ half: number; height: number; /** metres */ reach: number }
export interface LightInfo { width: number; /** whole picture: the light map with one panorama per probe below it */ height: number; lightHeight: number; /** light of a full texel */ range: number; probe: readonly number[] }
export interface DistrictSite {
  id: string; label: string; /** ids on the map that this model replaces */ buildings: readonly string[];
  /** game position of the frame, metres */ origin: number[]; /** radians */ yaw: number; /** minX, maxX, minZ, maxZ */ footprint: number[];
  /** rooms with a roof: minX, maxX, minY, maxY, minZ, maxZ */ inside: readonly (readonly number[])[]; probes: readonly Probe[]; light: LightInfo | null; doors: readonly DoorSpec[];
  anchors: { id: string; kind: string; position: number[]; yaw: number }[]; floors: { id: string; y: number; surface: string; ring: number[][]; ceilingY: number }[];
}
/** centre: stands on the ground at its foot point. high: on the highest ground below it, with a slab that reaches down. posts: like centre, for legs far apart. */
export type Seat = 'centre' | 'high' | 'posts';
export interface PropKind { /** half width and half depth of what touches the ground */ foot: readonly number[]; seat: Seat; /** solids: minX, maxX, minY, maxY, minZ, maxZ */ boxes: readonly (readonly number[])[] }
export interface PropSpot { kind: string; zone: string; x: number; z: number; yaw: number }
/** A convex piece that is laid on the terrain, in game coordinates. */
export interface GroundPiece { slot: string; lift: number; ring: readonly (readonly number[])[]; sign?: string; uv?: readonly (readonly number[])[] }
