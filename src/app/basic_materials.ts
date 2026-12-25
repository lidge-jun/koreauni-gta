import { Color, MeshStandardNodeMaterial } from 'three/webgpu';
import type { MaterialName, MaterialPort } from '../contracts/materials.ts';

/** Flat colours for the first playable build. src/render replaces this port with scanned materials. */
const LOOK: Record<MaterialName, [colour: number, roughness: number, metalness?: number]> = {
  asphalt: [0x3c3d40, 0.92], asphaltMarked: [0xe8e6df, 0.7], sidewalk: [0x9b9892, 0.9], kerb: [0xa8a59e, 0.85], stonePaving: [0xb3aca0, 0.8], brickPaving: [0x95594a, 0.88],
  grass: [0x5a7038, 1], dirt: [0x77634a, 1], stairs: [0xaaa59b, 0.85], water: [0x2f4f57, 0.08], ice: [0xdcebf2, 0.12],
  granite: [0xb8b1a4, 0.8], graniteDark: [0x6d6a66, 0.75], redBrick: [0x8a4636, 0.9], concrete: [0x9c9a95, 0.9], plaster: [0xcfc8b8, 0.92], metalPanel: [0x9aa1a7, 0.4, 0.8], glass: [0x33444c, 0.06, 0.1],
  roof: [0x5d6a5f, 0.9], wood: [0x7b5638, 0.75], metalPainted: [0x50585c, 0.5, 0.3], signEmissive: [0xffffff, 0.6],
  facadeShop: [0xbfb7a8, 0.85], facadeHousing: [0x9d6350, 0.9], facadeOffice: [0xa9adb0, 0.6], facadeCampus: [0xbab19f, 0.82], facadeFar: [0xa29c93, 0.95],
};
export function createBasicMaterials(): MaterialPort {
  const cache = new Map<string, MeshStandardNodeMaterial>();
  const make = (name: MaterialName, o: Parameters<MaterialPort['variant']>[1]): MeshStandardNodeMaterial => {
    const key = `${name}|${o.colour ?? ''}|${o.roughness ?? ''}|${o.emissive ?? ''}|${o.transparent ?? ''}`;
    let m = cache.get(key);
    if (!m) {
      const [colour, roughness, metalness = 0] = LOOK[name];
      m = new MeshStandardNodeMaterial({ color: new Color(o.colour ?? colour), roughness: o.roughness ?? roughness, metalness });
      if (o.emissive) { m.emissive = m.color.clone(); m.emissiveIntensity = o.emissive; }
      if (o.transparent) { m.transparent = true; m.opacity = 0.35; m.depthWrite = false; }
      m.name = name;
      cache.set(key, m);
    }
    return m;
  };
  return { get: (n) => make(n, {}), variant: make };
}
