import type { PointInfo } from '../contracts/world.ts';

type P2 = [number, number];
/** public/data/world.json as written by tools/build_world.py. Only src/world reads it at run time. */
export interface WorldFile {
  attribution: string[];
  bounds: [number, number, number, number];
  buildings: {
    id: string; name: string | null; kind: string; levels: number; heightSource: 'height' | 'levels' | 'estimated'; area: number;
    baseY: number; topGroundY: number; roofY: number; ring: P2[]; holes: P2[][];
    /** 'vworld' outlines are traced from the national base map, 'survey' ones are read in road views; both are private references. */ source: 'osm' | 'overture' | 'vworld' | 'survey';
  }[];
  underground: { id: string; name: string | null; kind: string; underground: true; levels: number; area: number; ring: P2[] }[];
  holes: { id: string; ring: P2[] }[];
  roads: {
    id: string; kind: string; name: string | null; width: number; lanes: number; oneway: boolean; bridge: boolean; tunnel: boolean;
    /** 1 above, -1 below another line; 2 is the elevated expressway, which also has deck heights. */ layer: number; deck?: number[];
    drive: boolean; /** 1 or 0 for the whole line, or one digit per segment: part of the largest drivable network. */ main: 0 | 1 | string; pts: P2[];
  }[];
  areas: { id: string; kind: string; name: string | null; surface: string | null; ring: P2[] }[];
  pois: { id: string; name: string; kind: string; p: P2; sign: boolean; building: string | null }[];
  points: { kind: PointInfo['kind']; name: string | null; ref: string | null; p: P2 }[];
}
