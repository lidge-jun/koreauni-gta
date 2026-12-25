/** Which scan each named surface uses and how it is laid. Layer numbers follow LAYERS in src/render/bake/scans.py. */
export const LAYER = {
  asphalt: 0, asphaltFine: 1, block: 2, concrete: 3, concreteFloor: 4, graniteTile: 5, slab: 6, paver: 7, brick: 8, brickLong: 9,
  plaster: 10, stucco: 11, tileLong: 12, tileSquare: 13, wood: 14, sheet: 15, rust: 16, grass: 17, dirt: 18, bark: 19,
} as const;
export const LAYER_COUNT = 20;

export interface Surface {
  layer: number; /** metres covered by the picture */ size: number;
  /** strength of the relief, 1 = as scanned */ bump: number;
  /** 0..1, how much of the scan's own colour variation is kept */ keep: number;
  /** adds to the scan's roughness, which is then clamped */ rough: number;
  /** A second reading, turned and enlarged, hides the repeat. Off for bricks and tiles, whose courses must line up. */ loose: boolean;
  /** Lies flat and collects water. */ ground: boolean;
  /** 0..1, how deep the wear and rust patches may go */ wear: number;
  /** laid in half-overlapping blocks of this size, metres */ blocks: readonly [number, number] | null;
}
const s = (layer: number, size: number, o: Partial<Surface> = {}): Surface => ({ layer, size, bump: 1, keep: 1, rough: 0, loose: false, ground: false, wear: 0, blocks: null, ...o });
const L = LAYER;
/** Keys are the names of contracts/materials.ts plus the finer names the city geometry uses for its own parts. */
export const SURFACES: Readonly<Record<string, Surface>> = {
  asphalt: s(L.asphalt, 3, { loose: true, ground: true, bump: 1.1 }), asphaltMarked: s(L.asphalt, 3, { ground: true, bump: 0.7, keep: 0.4 }),
  sidewalk: s(L.concreteFloor, 3, { ground: true, loose: true, keep: 0.7, blocks: [0.2, 0.1] }), stonePaving: s(L.concreteFloor, 3, { ground: true, loose: true, keep: 0.7, blocks: [0.6, 0.3] }), brickPaving: s(L.paver, 2, { ground: true }), kerb: s(L.concrete, 2.16, { loose: true, bump: 0.8 }),
  stairs: s(L.concreteFloor, 3, { ground: true, loose: true }), grass: s(L.grass, 2, { loose: true, bump: 1.3 }), dirt: s(L.dirt, 2.07, { loose: true, ground: true }), roof: s(L.concreteFloor, 3, { loose: true, ground: true, keep: 0.8 }),
  concrete: s(L.concrete, 2.16, { loose: true }), plaster: s(L.plaster, 2, { loose: true, bump: 0.8 }), granite: s(L.graniteTile, 2.3, { bump: 0.8 }), graniteDark: s(L.slab, 1.8, { bump: 0.7 }), redBrick: s(L.brick, 1.4, { bump: 1.2 }),
  metalPanel: s(L.plaster, 2, { bump: 0.12, keep: 0.25, rough: -0.4, wear: 0.15 }), wood: s(L.wood, 1.5), metalPainted: s(L.stucco, 3, { bump: 0.1, keep: 0.2, rough: -0.35, wear: 0.18 }),
  slab: s(L.slab, 1.8, { bump: 0.9 }), tile: s(L.tileLong, 1.27), bark: s(L.bark, 1.6, { bump: 1.5 }), cloth: s(L.stucco, 1.1, { bump: 0.5, keep: 0.4, rough: 0.2 }), cable: s(L.stucco, 1, { bump: 0, keep: 0, rough: -0.1 }), leaf: s(L.stucco, 0.4, { bump: 0.3, keep: 0.5, rough: -0.25 }),
};
/** Mean colour (sRGB) and roughness when nobody asks for another. */
export const LOOK: Readonly<Record<string, readonly [colour: number, roughness: number, metalness?: number]>> = {
  asphalt: [0x47484a, 0.92], asphaltMarked: [0xd9d6cc, 0.7], sidewalk: [0x8d8a83, 0.88], kerb: [0x9d9a93, 0.85], stonePaving: [0x989387, 0.82], brickPaving: [0x8a5a4c, 0.88],
  grass: [0x5a6a34, 0.95], dirt: [0x77634a, 0.95], stairs: [0x9a968d, 0.85], water: [0x1f3338, 0.04], ice: [0xd6e6ee, 0.12],
  granite: [0xb3aca0, 0.72], graniteDark: [0x625f5c, 0.6], redBrick: [0x824334, 0.88], concrete: [0x94928d, 0.88], plaster: [0xcfc8b8, 0.9], metalPanel: [0x9aa1a7, 0.38, 0.75], glass: [0x26343a, 0.03],
  roof: [0x5d6a5f, 0.88], wood: [0x7b5638, 0.65], metalPainted: [0x50585c, 0.45], signEmissive: [0xffffff, 0.5],
  facadeShop: [0xbfb7a8, 0.8], facadeHousing: [0x8d5545, 0.88], facadeOffice: [0xa0a4a8, 0.6], facadeCampus: [0xb3aa99, 0.75], facadeFar: [0xffffff, 0.9],
};
/** Walls with windows drawn by the shader: wall scan, window grid in metres, share of lit rooms at night. */
export interface Facade { surface: string; pitch: number; width: number; height: number; sill: number; lit: number; ribbon: boolean }
export const FACADES: Readonly<Record<string, Facade>> = {
  facadeShop: { surface: 'tile', pitch: 3.0, width: 2.2, height: 1.7, sill: 0.85, lit: 0.55, ribbon: true }, facadeHousing: { surface: 'redBrick', pitch: 3.1, width: 1.7, height: 1.35, sill: 0.95, lit: 0.42, ribbon: false },
  facadeOffice: { surface: 'metalPanel', pitch: 1.5, width: 1.36, height: 2.1, sill: 0.7, lit: 0.5, ribbon: true }, facadeCampus: { surface: 'granite', pitch: 2.7, width: 1.5, height: 2.0, sill: 0.85, lit: 0.4, ribbon: false },
  facadeFar: { surface: 'plaster', pitch: 3.0, width: 1.7, height: 1.45, sill: 0.9, lit: 0.36, ribbon: false },
};
