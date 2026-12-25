/** How the poles of the traffic lights get from the worker that builds a chunk to the lamps on the page. Free of three.js, like everything the worker loads. */
import type { Signal } from './furniture.ts';
import type { Placement, Placements } from './street.ts';

/** Poles travel with the repeated objects of their chunk under this name. */
const KEY = 'signal';
type WithPoles = Placements & { [KEY]?: Placement[] };
/** Place of a pole: x, y, z, direction towards the roadway, half the width of the road, 1 with an arm over the lanes. */
export function placeSignal(into: Placements, s: Signal, y: number): void { ((into as WithPoles)[KEY] ??= []).push([s.x, y, s.z, Math.atan2(s.nx, s.nz), s.half, s.mast ? 1 : 0]); }
export const signalsIn = (p: Placements): readonly Placement[] => (p as WithPoles)[KEY] ?? [];
export const isSignal = (name: string): boolean => name === KEY;
