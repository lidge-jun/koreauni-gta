import type { Anchor, AnchorKind } from '../../contracts/place.ts';
import type { FloorSpec, Surface } from '../../contracts/world.ts';
import { toGame } from '../campus/landmark.ts';

/** A painted, paved or asphalted band that is laid on the ground when the game starts. line: x, z in the frame of the site. */
export interface StripSpec { slot: string; /** metres */ w: number; /** metres above the ground */ lift: number; /** linear */ c: number[]; line: number[][] }
/** Written by build.mjs. Frame: X to the right for someone who looks at the front, Y up, Z towards that person. */
export interface GateSite {
  id: string; label: string; /** map ids that this model replaces */ buildings: string[]; /** game position, metres */ origin: number[]; /** radians */ yaw: number; /** minX, maxX, minZ, maxZ */ footprint: number[];
  /** range: light of a full texel; null without rooms */ rooms: { range: number } | null;
  anchors: { id: string; kind: string; position: number[]; yaw: number }[]; floors: { id: string; y: number; surface: string; ring: number[][]; ceilingY: number }[]; strips: StripSpec[];
}
/** Name in the place registry and prefix of its files. */
export const placeId = (s: GateSite): string => (s.rooms ? 'haesong_library' : 'gate_' + s.id);
export const floorsOf = (s: GateSite): FloorSpec[] => s.floors.map((f) => ({ id: placeId(s) + '.' + f.id, y: f.y + s.origin[1]!, surface: f.surface as Surface, ceilingY: f.ceilingY + s.origin[1]!, ring: f.ring.map((p) => toGame(s, p[0]!, p[1]!)) }));
export const anchorsOf = (s: GateSite): Anchor[] => s.anchors.map((a) => { const [x, z] = toGame(s, a.position[0]!, a.position[2]!); return { id: placeId(s) + '.' + a.id, kind: a.kind as AnchorKind, position: { x, y: a.position[1]! + s.origin[1]!, z }, yaw: a.yaw + s.yaw }; });
