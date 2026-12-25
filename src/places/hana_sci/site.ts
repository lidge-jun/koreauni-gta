import type { FloorSpec, Surface } from '../../contracts/world.ts';
import type { Anchor, AnchorKind } from '../../contracts/place.ts';

/** Written by build.py. Site frame: x along the axis of Hana Square, y absolute height, z towards the Science Library. */
export interface LandmarkSite {
  id: string; label: string; buildingIds: readonly string[];
  /** game position of the frame, metres */ origin: readonly number[]; /** radians */ yaw: number;
  /** middle of the building in the site frame */ centre: readonly number[];
  /** minX, maxX, minZ, maxZ in the site frame */ footprint: readonly number[];
  floors: readonly { id: string; y: number; surface: string; ring: readonly (readonly number[])[]; ceilingY: number }[];
  anchors: readonly { id: string; kind: string; position: readonly number[]; yaw: number }[];
}

type Frame = Pick<LandmarkSite, 'origin' | 'yaw'>;
export function toGame(s: Frame, x: number, z: number): [number, number] {
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  return [s.origin[0]! + x * cos + z * sin, s.origin[2]! - x * sin + z * cos];
}
export function toSite(s: Frame, gx: number, gz: number): [number, number] {
  const dx = gx - s.origin[0]!, dz = gz - s.origin[2]!, sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  return [dx * cos - dz * sin, dx * sin + dz * cos];
}
/** Distance on the ground from a game position to the outline of the building. */
export function distanceTo(s: LandmarkSite, gx: number, gz: number): number {
  const [x, z] = toSite(s, gx, gz), [x0, x1, z0, z1] = s.footprint as [number, number, number, number];
  return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
}
export const floorsOf = (s: LandmarkSite): FloorSpec[] => s.floors.map((f) => ({ id: s.id + '.' + f.id, y: f.y, surface: f.surface as Surface, ceilingY: f.ceilingY, ring: f.ring.map((p) => toGame(s, p[0]!, p[1]!)) }));
export const anchorsOf = (s: LandmarkSite): Anchor[] => s.anchors.map((a) => {
  const [x, z] = toGame(s, a.position[0]!, a.position[2]!);
  return { id: a.id, kind: a.kind as AnchorKind, position: { x, y: a.position[1]!, z }, yaw: a.yaw + s.yaw };
});

export type Level = 0 | 1 | 2;
/** Metres from the outline. A model is kept until the camera is SLACK beyond its limit. */
export const NEAR = 60, MIDDLE = 170, SLACK = 12, ROOMS_IN = 45, ROOMS_OUT = 70;
export function pickLevel(now: Level, d: number): Level {
  const near = now === 0 ? NEAR + SLACK : NEAR, middle = now < 2 ? MIDDLE + SLACK : MIDDLE;
  return d < near ? 0 : d < middle ? 1 : 2;
}
export function readCollision(b: ArrayBuffer): { vertices: Float32Array; indices: Uint32Array } {
  const [nv, nf] = new Uint32Array(b, 0, 2) as unknown as [number, number];
  if (b.byteLength !== 8 + nv * 12 + nf * 12) throw new Error('collision file has the wrong length');
  return { vertices: new Float32Array(b, 8, nv * 3), indices: new Uint32Array(b, 8 + nv * 12, nf * 3) };
}
