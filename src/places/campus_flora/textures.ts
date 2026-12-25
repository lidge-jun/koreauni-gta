/**
 * One procedural atlas for the whole module: stone, soil, iron and every leaf and blossom card.
 * It is drawn pixel by pixel, so the browser and the node tests get the same picture without a canvas.
 */
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
} from 'three/webgpu';

export const ATLAS_GRID = 4;
export const CELL_PX = 128;
export const ATLAS_PX = ATLAS_GRID * CELL_PX;

export const CELL = {
  granite: 0,
  boulder: 1,
  soil: 2,
  iron: 3,
  boxwood: 4,
  boxwoodSprig: 5,
  rose: 6,
  azalea: 7,
  leafSprig: 8,
  fern: 9,
  whiteFlower: 10,
  goldFlower: 11,
  ivyA: 12,
  ivyB: 13,
} as const;
export type CellName = keyof typeof CELL;

/** Cells without transparent pixels. */
export const OPAQUE_CELLS: readonly CellName[] = ['granite', 'boulder', 'soil', 'iron', 'boxwood'];

/** u0, v0, u1, v1 of a cell. The inset keeps coarse mip levels from reading the neighbour. */
export function cellUv(name: CellName): readonly [number, number, number, number] {
  const i = CELL[name];
  const col = i % ATLAS_GRID;
  const row = Math.floor(i / ATLAS_GRID);
  const pad = 0.012;
  return [
    col / ATLAS_GRID + pad,
    row / ATLAS_GRID + pad,
    (col + 1) / ATLAS_GRID - pad,
    (row + 1) / ATLAS_GRID - pad,
  ];
}

/** Deterministic stream of numbers in 0..1 (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rgb = readonly [number, number, number];
const hex = (h: number): Rgb => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const shade = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

/** Draws into one cell. Coordinates run 0..1, y up. */
class CellPainter {
  private readonly data: Uint8Array;
  private readonly ox: number;
  private readonly oy: number;

  constructor(data: Uint8Array, name: CellName) {
    this.data = data;
    this.ox = (CELL[name] % ATLAS_GRID) * CELL_PX;
    this.oy = Math.floor(CELL[name] / ATLAS_GRID) * CELL_PX;
  }

  private put(px: number, py: number, c: Rgb, a: number): void {
    if (px < 0 || py < 0 || px >= CELL_PX || py >= CELL_PX) return;
    const o = ((this.oy + py) * ATLAS_PX + this.ox + px) * 4;
    for (let k = 0; k < 3; k++) this.data[o + k] = Math.max(0, Math.min(255, Math.round(c[k]!)));
    this.data[o + 3] = a;
  }

  fill(colour: (x: number, y: number) => Rgb, alpha = 255): void {
    for (let y = 0; y < CELL_PX; y++) {
      for (let x = 0; x < CELL_PX; x++) this.put(x, y, colour((x + 0.5) / CELL_PX, (y + 0.5) / CELL_PX), alpha);
    }
  }

  /** Pointed leaf from its stem end along angle, with a bright midrib and darker edges. */
  leaf(x: number, y: number, angle: number, length: number, width: number, c: Rgb): void {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    this.scan(x + (ca * length) / 2, y + (sa * length) / 2, length * 0.6 + width, (px, py) => {
      const dx = px - x;
      const dy = py - y;
      const t = (dx * ca + dy * sa) / length;
      if (t < 0 || t > 1) return null;
      const across = Math.abs(-dx * sa + dy * ca);
      const half = (width / 2) * Math.sin(Math.PI * Math.pow(t, 0.8));
      if (across > half) return null;
      const rib = across < width * 0.06 ? 1.22 : 1 - 0.28 * (across / Math.max(half, 1e-4));
      return shade(c, rib * (0.82 + 0.24 * t));
    });
  }

  disc(x: number, y: number, r: number, c: Rgb, colour?: (d: number, a: number) => number): void {
    this.scan(x, y, r, (px, py) => {
      const d = Math.hypot(px - x, py - y) / r;
      if (d > 1) return null;
      return shade(c, colour ? colour(d, Math.atan2(py - y, px - x)) : 1.08 - 0.3 * d);
    });
  }

  /** Lobed ivy leaf. */
  ivy(x: number, y: number, angle: number, r: number, c: Rgb): void {
    this.scan(x, y, r, (px, py) => {
      const d = Math.hypot(px - x, py - y) / r;
      const a = Math.atan2(py - y, px - x) - angle;
      const edge = 0.62 + 0.36 * Math.pow(Math.abs(Math.cos(a * 2.5)), 1.6);
      if (d > edge) return null;
      const vein = Math.abs(Math.sin(a * 2.5)) < 0.09 ? 1.3 : 1;
      return shade(c, vein * (1.05 - 0.32 * (d / edge)));
    });
  }

  private scan(cx: number, cy: number, r: number, pixel: (x: number, y: number) => Rgb | null): void {
    const x0 = Math.floor((cx - r) * CELL_PX);
    const x1 = Math.ceil((cx + r) * CELL_PX);
    const y0 = Math.floor((cy - r) * CELL_PX);
    const y1 = Math.ceil((cy + r) * CELL_PX);
    // Two clear pixels at the rim of every cell keep cards apart in the mip levels.
    for (let y = Math.max(2, y0); y <= Math.min(CELL_PX - 3, y1); y++) {
      for (let x = Math.max(2, x0); x <= Math.min(CELL_PX - 3, x1); x++) {
        const c = pixel((x + 0.5) / CELL_PX, (y + 0.5) / CELL_PX);
        if (c) this.put(x, y, c, 255);
      }
    }
  }
}

/** RGBA pixels of the atlas, first row at v = 0. */
export function paintFloraAtlas(): Uint8Array {
  const data = new Uint8Array(ATLAS_PX * ATLAS_PX * 4);
  const cell = (name: CellName): CellPainter => new CellPainter(data, name);
  const r = seededRandom(0x1905);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!;

  // Pocheon granite: pale ground with black mica and white feldspar grains.
  cell('granite').fill(() => {
    const u = r();
    return u < 0.07 ? [118, 114, 110] : u < 0.17 ? [232, 229, 222] : shade([198, 193, 184], 0.93 + r() * 0.13);
  });
  // Weathered boulder: coarse blotches under the same grain.
  const blots = Array.from({ length: 26 }, () => [r(), r(), 0.05 + r() * 0.13, 0.78 + r() * 0.4] as const);
  cell('boulder').fill((x, y) => {
    let k = 1;
    for (const [bx, by, br, bk] of blots) if (Math.hypot(x - bx, y - by) < br) k *= 0.6 + 0.4 * bk;
    return shade([188, 184, 176], k * (0.84 + r() * 0.3));
  });
  cell('soil').fill(() => shade([92, 70, 52], 0.62 + r() * 0.6));
  cell('iron').fill(() => shade([58, 60, 60], 0.88 + r() * 0.2));

  // Clipped boxwood: a closed skin of small round leaves.
  const greens = [hex(0x4f6f30), hex(0x5d8039), hex(0x3f5c28), hex(0x6d9044), hex(0x2f4720)];
  const box = cell('boxwood');
  box.fill(() => shade(hex(0x26391a), 0.8 + r() * 0.4));
  for (let i = 0; i < 620; i++) box.leaf(r(), r(), r() * 6.283, 0.075 + r() * 0.03, 0.055, pick(greens));

  const clear = (name: CellName, c: Rgb): CellPainter => {
    // Transparent pixels carry the leaf colour, otherwise coarse mip levels turn black at the edges.
    const p = cell(name);
    p.fill(() => c, 0);
    return p;
  };

  const sprig = clear('boxwoodSprig', hex(0x4f6f30));
  for (let i = 0; i < 150; i++) {
    const a = r() * 6.283;
    const d = Math.sqrt(r()) * 0.36;
    sprig.leaf(0.5 + Math.cos(a) * d, 0.5 + Math.sin(a) * d, a + (r() - 0.5) * 1.6, 0.11, 0.07, pick(greens));
  }

  // Crimson roses: overlapping petals drawn as a spiral.
  const rose = clear('rose', hex(0x7c1526));
  const roseLeaf = [hex(0x33552a), hex(0x456b33), hex(0x2a4522)];
  for (let i = 0; i < 46; i++) rose.leaf(0.12 + r() * 0.76, 0.1 + r() * 0.72, r() * 6.283, 0.17, 0.1, pick(roseLeaf));
  for (let i = 0; i < 13; i++) {
    // An even spread over the card, larger blooms towards the top.
    const a = i * 2.39996;
    const d = Math.sqrt((i + 0.5) / 13) * 0.36;
    const y = 0.5 + Math.sin(a) * d;
    rose.disc(0.5 + Math.cos(a) * d, y, 0.075 + 0.03 * y, pick([hex(0x8c1328), hex(0x74101f), hex(0xa01c33)]), (e, q) => {
      const petal = Math.abs(Math.sin(e * 7 + q * 1.5));
      return (0.55 + 0.5 * e) * (0.8 + 0.4 * petal);
    });
  }

  // Azalea: a dense head of five-petal flowers.
  const azalea = clear('azalea', hex(0xc23f7c));
  for (let i = 0; i < 60; i++) azalea.leaf(0.12 + r() * 0.76, 0.12 + r() * 0.72, r() * 6.283, 0.13, 0.06, pick(greens));
  for (let i = 0; i < 34; i++) {
    const a = r() * 6.283;
    const d = Math.sqrt(r()) * 0.34;
    const x = 0.5 + Math.cos(a) * d;
    const y = 0.54 + Math.sin(a) * d;
    const c = pick([hex(0xc8437f), hex(0xdb6a9c), hex(0xb52f69), hex(0xe48bb2)]);
    for (let k = 0; k < 5; k++) {
      const q = (k / 5) * 6.283 + i;
      azalea.disc(x + Math.cos(q) * 0.036, y + Math.sin(q) * 0.036, 0.034, c);
    }
    azalea.disc(x, y, 0.014, hex(0x7d1d45));
  }

  const leaves = clear('leafSprig', hex(0x456b33));
  for (let i = 0; i < 70; i++) {
    const a = 1.57 + (r() - 0.5) * 2.6;
    const d = r() * 0.55;
    leaves.leaf(0.5 + Math.cos(a) * d * 0.7, 0.05 + Math.max(0, Math.sin(a)) * d, a + (r() - 0.5), 0.2, 0.1, pick(roseLeaf));
  }

  // Fern frond: pairs of leaflets that shorten towards the tip (v = 1).
  const fern = clear('fern', hex(0x4d7a35));
  const fernTones = [hex(0x4d7a35), hex(0x5f8f40), hex(0x3d652c)];
  for (let i = 0; i < 24; i++) {
    const t = i / 24;
    const len = 0.44 * Math.pow(1 - t, 0.75) * (0.55 + 0.45 * Math.min(1, t * 6));
    for (const side of [-1, 1]) {
      fern.leaf(0.5, 0.03 + t * 0.93, 1.5708 - side * (1.18 - t * 0.35), Math.max(0.04, len), 0.052, pick(fernTones));
    }
  }
  for (let i = 0; i < 120; i++) fern.disc(0.5, 0.03 + (i / 120) * 0.92, 0.011, hex(0x6b7a3a));

  const meadow = (name: 'whiteFlower' | 'goldFlower', petal: readonly Rgb[], eye: Rgb): void => {
    const p = clear(name, hex(0x5d7f3a));
    for (let i = 0; i < 34; i++) {
      p.leaf(0.2 + r() * 0.6, 0.02, 1.5708 + (r() - 0.5) * 0.8, 0.34 + r() * 0.44, 0.035, pick([hex(0x5d7f3a), hex(0x6f9444), hex(0x4a6a2f)]));
    }
    for (let i = 0; i < 9; i++) {
      const x = 0.14 + r() * 0.72;
      const y = 0.52 + r() * 0.38;
      const c = pick(petal);
      for (let k = 0; k < 8; k++) p.leaf(x, y, (k / 8) * 6.283 + i, 0.085, 0.045, c);
      p.disc(x, y, 0.022, eye);
    }
  };
  // Siberian chrysanthemum (구절초) and mountain daisy (산국), which flower along the trail in autumn.
  meadow('whiteFlower', [hex(0xf4f0ea), hex(0xe9dcec), hex(0xd9c6e4)], hex(0xe0b23a));
  meadow('goldFlower', [hex(0xf0c23a), hex(0xe5ad25)], hex(0xa8721c));

  const ivy = (name: 'ivyA' | 'ivyB', tones: readonly number[]): void => {
    const p = clear(name, hex(tones[0]!));
    for (let i = 0; i < 44; i++) {
      const a = r() * 6.283;
      const d = Math.sqrt(r()) * 0.37;
      p.ivy(0.5 + Math.cos(a) * d, 0.5 + Math.sin(a) * d, -1.57 + (r() - 0.5) * 1.4, 0.085 + r() * 0.05, hex(pick(tones)));
    }
  };
  ivy('ivyA', [0x3f5f2c, 0x4d7034, 0x34502a, 0x5b7d3b]);
  ivy('ivyB', [0x8a2f28, 0x6b6a2e, 0xa3472c, 0x4d6a32]);
  return data;
}

export function createFloraAtlas(): DataTexture {
  const tex = new DataTexture(paintFloraAtlas(), ATLAS_PX, ATLAS_PX, RGBAFormat, UnsignedByteType);
  tex.name = 'campus_flora.atlas';
  tex.colorSpace = SRGBColorSpace;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
