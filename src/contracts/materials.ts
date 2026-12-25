import type { Material } from 'three/webgpu';

export const MATERIAL_NAMES = [
  'asphalt', 'asphaltMarked', 'sidewalk', 'kerb', 'stonePaving', 'brickPaving', 'grass', 'dirt', 'stairs', 'water', 'ice',
  'granite', 'graniteDark', 'redBrick', 'concrete', 'plaster', 'metalPanel', 'glass', 'roof', 'wood', 'metalPainted', 'signEmissive',
  'facadeShop', 'facadeHousing', 'facadeOffice', 'facadeCampus', 'facadeFar',
] as const;
export type MaterialName = (typeof MATERIAL_NAMES)[number];

/**
 * Geometry conventions every material relies on:
 * - uv: metres along the surface (u horizontal, v up for walls; x and z for ground).
 * - facade materials also read these float attributes:
 *   aFacade  vec4: wall length m, wall height m, floor height m, seed 0..1
 *   aTint    vec3: linear base colour multiplier
 */
export interface MaterialPort {
  /** Shared instance. Do not modify it; ask for a variant instead. */
  get(name: MaterialName): Material;
  /** Cached by name and options. colour: 0xRRGGBB sRGB. roughness and emissive: absolute values. */
  variant(name: MaterialName, o: { colour?: number; roughness?: number; emissive?: number; transparent?: boolean }): Material;
}
