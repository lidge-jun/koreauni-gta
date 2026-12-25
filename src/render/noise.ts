import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three/webgpu';

const SIZE = 256;
/** Tileable value noise with several octaves, 0..1 and stretched to the full range. */
export function tileNoise(cells: number, octaves: number, seed: number, size = SIZE): Float32Array {
  const out = new Float32Array(size * size); let gain = 1;
  for (let o = 0; o < octaves; o++, cells *= 2, gain *= 0.55) {
    const grid = new Float32Array(cells * cells); let s = (seed * 7919 + o * 104729) >>> 0;
    for (let i = 0; i < grid.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; let h = s; h = Math.imul(h ^ (h >>> 15), 2246822519); h ^= h >>> 13; grid[i] = (h >>> 0) / 4294967296; }
    for (let y = 0; y < size; y++) {
      const v = y / size * cells, y0 = Math.floor(v), fy = v - y0, sy = fy * fy * (3 - 2 * fy), r0 = (y0 % cells) * cells, r1 = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < size; x++) {
        const u = x / size * cells, x0 = Math.floor(u), fx = u - x0, sx = fx * fx * (3 - 2 * fx), c0 = x0 % cells, c1 = (x0 + 1) % cells;
        const a = grid[r0 + c0] + (grid[r0 + c1] - grid[r0 + c0]) * sx, b = grid[r1 + c0] + (grid[r1 + c1] - grid[r1 + c0]) * sx;
        out[y * size + x] += (a + (b - a) * sy) * gain;
      }
    }
  }
  let lo = Infinity, hi = -Infinity; for (const v of out) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo);
  return out;
}
/** r and g: broad patches, b: specks, a: medium patches. One picture feeds every surface, so it costs one sampler. */
export function noiseTexture(): DataTexture {
  const ch = [tileNoise(4, 6, 1), tileNoise(4, 6, 2), tileNoise(64, 2, 3), tileNoise(16, 4, 4)], px = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) for (let k = 0; k < 4; k++) px[i * 4 + k] = Math.round(ch[k][i] * 255);
  const t = new DataTexture(px, SIZE, SIZE, RGBAFormat); t.name = 'render noise';
  t.wrapS = t.wrapT = RepeatWrapping; t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
