/**
 * What a place needs to know before any file with geometry is loaded: where it stands, its floors and its anchors.
 * The description files hold heights relative to the building only; the height of the building comes from the terrain of the running game.
 */
import type { Anchor, AnchorKind } from '../../contracts/place.ts';
import type { FloorSpec, Surface, WorldQuery } from '../../contracts/world.ts';
import { apron, highestGround, makeFrame, toWorld } from './ground.ts';
import type { Apron, ApronSpec, Frame, P2 } from './ground.ts';

export type SubFrame = [number, number, number];
export interface ProbeMeta { /** x, z and yaw of a room that is turned inside the building; centre, min and max are in that frame */ frame?: SubFrame; centre: [number, number, number]; min: [number, number, number]; max: [number, number, number] }
export interface SiteMeta {
  id: string; label: string; buildings: string[]; origin: P2; yaw: number; footprint: P2[]; radius: number;
  /** Outline whose highest ground is the building's zero, when it is not the whole footprint. */ zeroRing?: P2[]; /** 'middle' takes the median instead of the highest ground */ zeroMode?: 'middle'; /** people inside this box get lamp light at night */ lit?: { box: [number, number, number, number, number, number] };
  floors: { id: string; y: number; surface: Surface; ring: P2[]; ceilingY: number }[];
  anchors: { id: string; kind: AnchorKind; position: [number, number, number]; yaw: number }[];
  aprons: ApronSpec[]; /** outlines that get a wall down to the ground */ footings: P2[][]; interior: null | { box: [number, number, number, number, number, number]; frame?: SubFrame };
  doors?: { parts: [string, string]; slide: number; at: [number, number, number]; reach: number }[];
  probes?: Record<string, ProbeMeta>; ice?: { cx: number; cz: number; hx: number; hz: number; r: number; y: number }; files: { far: string; mid: string; near: string; interior: string | null };
  [more: string]: unknown;
}

export interface Placed { frame: Frame; aprons: Apron[]; floors: FloorSpec[]; anchors: Anchor[]; /** world x, z */ centre: [number, number] }
/** Values above this are "no ceiling" and stay as they are. */
const OPEN_AIR = 900;
export function placeSite(world: Pick<WorldQuery, 'terrainHeight'>, meta: SiteMeta): Placed {
  const y = highestGround(world, meta.origin, meta.yaw, meta.zeroRing ?? meta.footprint, meta.zeroMode === 'middle'), f = makeFrame(meta.origin, meta.yaw, y), aprons = meta.aprons.map((a, i) => apron(world, f, a, meta.footprint, 'apron' + i + '-')), n = meta.footprint.length;
  return {
    frame: f, aprons, centre: toWorld(f, meta.footprint.reduce((t, p) => t + p[0], 0) / n, meta.footprint.reduce((t, p) => t + p[1], 0) / n),
    floors: [...meta.floors.map((q) => ({ ...q, y: y + q.y, ceilingY: q.ceilingY > OPEN_AIR ? q.ceilingY : y + q.ceilingY, ring: q.ring.map(([x, z]) => toWorld(f, x, z)) })), ...aprons.flatMap((a) => a.floors)],
    anchors: meta.anchors.map((a) => { const [x, z] = toWorld(f, a.position[0], a.position[2]), t = a.yaw + meta.yaw; return { id: a.id, kind: a.kind, yaw: Math.atan2(Math.sin(t), Math.cos(t)), position: { x, y: y + a.position[1], z } }; }),
  };
}
