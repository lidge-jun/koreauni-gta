/** What a building of this lane needs to know before its models are loaded. Written by assets-src/landmarks/posco_lib/build.py. */
export interface Room { min: number[]; max: number[]; /** where the picture for reflections was taken */ eye: number[] }
export interface DoorSpec { /** nodes that slide to the left and to the right */ nodes: string[]; at: number[]; /** metres */ slide: number; /** a person within this distance opens it */ reach: number }
/** Everything is in the frame of the building: X along the front, Y up from the lobby floor, Z towards the viewer. */
export interface Site {
  id: string; label: string; buildingIds: string[];
  /** game position of the frame, metres */ origin: number[]; /** radians */ yaw: number;
  /** minX, maxX, minZ, maxZ */ footprint: number[];
  floors: { id: string; y: number; surface: string; ring: number[][]; ceilingY: number }[];
  anchors: { id: string; kind: string; position: number[]; yaw: number }[];
  doors: DoorSpec[]; rooms: Room[];
}
