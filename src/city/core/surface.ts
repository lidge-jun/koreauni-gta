/** The named surfaces of the city and the families that are drawn together. No three.js here: the worker and node tests use it too. */
import { LOOK, SURFACES } from '../../render/materials/surfaces.ts';
import type { Surface } from '../../render/materials/surfaces.ts';
import { rgb } from './geo.ts';
import type { Rgb } from './geo.ts';

/** These carry their full colour in the tint, so they start from white. */
export const NEUTRAL: ReadonlySet<string> = new Set(['plaster', 'metalPainted', 'asphaltMarked', 'roof', 'wood']);
/** Names the material port does not have, and the port material that stands in. */
export const STAND_IN: Readonly<Record<string, string>> = { leaf: 'plaster', foliage: 'plaster', cover: 'plaster', bark: 'wood', tile: 'plaster', slab: 'plaster', cloth: 'plaster', cable: 'metalPainted' };

/** One picture-sharing draw per family: walls and objects, wet ground, and everything opaque at a distance. */
export type Family = 'solid' | 'floor' | 'town';
export const FAMILIES: readonly Family[] = ['solid', 'floor', 'town'];
/** The place in this list travels with every vertex, in the unused fourth number of the normal. */
export const SURFACE_NAMES = [
  'asphalt', 'asphaltMarked', 'sidewalk', 'stonePaving', 'brickPaving', 'grass', 'dirt', 'stairs', 'roof',
  'kerb', 'concrete', 'granite', 'graniteDark', 'redBrick', 'plaster', 'metalPanel', 'wood', 'metalPainted', 'slab', 'tile', 'cloth', 'cable', 'leaf', 'bark', 'glass',
] as const;
const FLOOR = new Set<string>(SURFACE_NAMES.slice(0, 9)), INDEX = new Map<string, number>(SURFACE_NAMES.map((n, i) => [n, i]));
export const surfaceIndex = (name: string): number | undefined => INDEX.get(name);
export const familyOf = (name: string, tier: number, far: boolean): Family | null => (!INDEX.has(name) ? null : far ? 'town' : tier === 0 && FLOOR.has(name) ? 'floor' : 'solid');

export interface SurfaceRow { look: Surface; /** multiplies the tint, linear */ colour: Rgb; /** what the material adds to the scan's roughness */ rough: number; metal: number; marked: boolean }
/** Small opaque glass such as bottles and lamp covers. Window panes have a material of their own. */
const GLASS: Surface = { ...SURFACES.cable, rough: -0.35 };
const WHITE: Rgb = [1, 1, 1];
/** Mean colours read from the street views where they differ from the general material: brown rather than crimson brick, sun-bleached paving and stone. */
const SEEN: Readonly<Record<string, number>> = { redBrick: 0xaa7460, concrete: 0xb7b4ac, granite: 0xd0cabe, graniteDark: 0x7e7a75, metalPanel: 0xd0d3d6, stonePaving: 0xaaa499, sidewalk: 0xa19d95, brickPaving: 0x9c6c5c, asphalt: 0x5b5a59, kerb: 0xaeaaa2 };
export const SURFACE_ROWS: readonly SurfaceRow[] = SURFACE_NAMES.map((n) => {
  if (n === 'glass') return { look: GLASS, colour: [0.12, 0.13, 0.135], rough: 0, metal: 0, marked: false };
  const base = STAND_IN[n] ?? n, look = SURFACES[n], [mapped, rough, metal = 0] = LOOK[base], hex = SEEN[n] ?? mapped, c = NEUTRAL.has(base) ? WHITE : rgb(hex);
  return { look, colour: n === 'leaf' ? [0.55, 0.55, 0.55] : c, rough: look.rough + (n === 'cloth' ? 0.95 : rough) - (look.ground ? 0.85 : 0.88), metal, marked: n === 'asphaltMarked' };
});
