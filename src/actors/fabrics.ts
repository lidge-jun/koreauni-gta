import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping, UnsignedByteType } from 'three/webgpu';

/** Cloth seen from close by. The number is the layer of the picture; Varsity is wool whose second colour is leather. */
export const Fabric = { None: 0, Cotton: 1, Denim: 2, Knit: 3, Leather: 4, Nylon: 5, Wool: 6, Varsity: 7 } as const;
/** Edge of one tile of the pattern in metres. */
export const TILE_M = 0.024;
const N = 256, LAYERS = 7;
type Height = (x: number, y: number) => number;

const FABRIC_OF: Readonly<Record<string, number>> = { 'top.knit': Fabric.Knit, 'top.shirt': Fabric.Cotton, 'top.blouse': Fabric.Cotton, 'top.field': Fabric.Cotton, 'top.suit': Fabric.Wool, 'top.padded': Fabric.Nylon, 'top.coat': Fabric.Wool, 'top.varsity': Fabric.Varsity, 'top.hoodie': Fabric.Cotton, 'bottom.jeans': Fabric.Denim, 'bottom.wool': Fabric.Wool, 'bottom.skirt': Fabric.Wool, 'shoes.leather': Fabric.Leather, 'shoes.boots': Fabric.Leather, 'shoes.flats': Fabric.Leather, 'shoes.sneaker': Fabric.Leather, 'bag.back': Fabric.Nylon, 'bag.tote': Fabric.Cotton };
export const fabricOf = (part: string): number => FABRIC_OF[part] ?? Fabric.None;

/** Weaves, stitches and grain as height fields: red and green lean, blue brightness around one half, alpha roughness around one half. */
export function createFabrics(): DataArrayTexture {
  let seed = 0x2545f491; const rnd = (): number => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; }, at = (x: number, y: number): number => ((y + N) % N) * N + ((x + N) % N), TAU = Math.PI * 2;
  const field = (f: Height): Float32Array => { const h = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) h[y * N + x] = f((x + 0.5) / N, (y + 0.5) / N); return h; };
  const soften = (h: Float32Array, times: number): Float32Array => { let a = h; for (let k = 0; k < times; k++) { const b = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) b[y * N + x] = (a[at(x, y)]! * 2 + a[at(x - 1, y)]! + a[at(x + 1, y)]! + a[at(x, y - 1)]! + a[at(x, y + 1)]!) / 6; a = b; } return a; };
  const level = (h: Float32Array): Float32Array => { let lo = Infinity, hi = -Infinity; for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); } return h.map((v) => (v - lo) / (hi - lo || 1)); }, rough = level(soften(field(() => rnd()), 2));
  // Loose fibres: short strokes in all directions.
  const fibres = new Float32Array(N * N); for (let k = 0; k < 5200; k++) { let x = rnd() * N, y = rnd() * N, a = rnd() * TAU; const v = 0.3 + rnd() * 0.7; for (let i = 0; i < 16; i++) { const o = at(Math.floor(x), Math.floor(y)); fibres[o] = Math.max(fibres[o]!, v); x += Math.cos(a); y += Math.sin(a); a += (rnd() - 0.5) * 0.35; } }
  const cells = Array.from({ length: 700 }, () => [rnd(), rnd()] as const), grid = Array.from({ length: 256 }, () => [] as (readonly [number, number])[]); for (const c of cells) grid[Math.floor(c[1] * 16) * 16 + Math.floor(c[0] * 16)]!.push(c);
  const grain: Height = (x, y) => { let a = 9, b = 9; const cx = Math.floor(x * 16), cy = Math.floor(y * 16); for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) for (const c of grid[((cy + j + 16) % 16) * 16 + ((cx + i + 16) % 16)]!) { let dx = Math.abs(c[0] - x), dy = Math.abs(c[1] - y); dx = Math.min(dx, 1 - dx); dy = Math.min(dy, 1 - dy); const d = Math.hypot(dx, dy); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return Math.min(1, (b - a) * 60); };
  const stitch: Height = (x, y) => { const u = (x * 10) % 1, side = u < 0.5 ? 1 : -1, w = Math.abs(u - 0.5) * 2, v = (y * 12 + w * 0.62 * 1 + 9) % 1; return Math.sin(Math.PI * Math.min(1, w * 1.15)) ** 0.7 * (0.35 + 0.65 * Math.sin(Math.PI * v) ** 0.8) + side * 0; };
  const layers: readonly { h: Float32Array; lean: number; shade: number }[] = [
    { h: new Float32Array(N * N).fill(0.5), lean: 0, shade: 0 },
    { h: level(field((x, y) => { const o = Math.floor(y * N) * N + Math.floor(x * N), a = Math.sin(x * TAU * 40), b = Math.sin(y * TAU * 40); return a * b + 0.5 * (a * a + b * b) + rough[o]! * 1.5; })), lean: 0.5, shade: 0.24 },
    { h: level(field((x, y) => { const o = Math.floor(y * N) * N + Math.floor(x * N); return Math.sin((x + y) * TAU * 26) + 0.45 * Math.sin((x * 3 - y) * TAU * 26) + rough[o]! * 1.7; })), lean: 0.65, shade: 0.55 },
    { h: level(field((x, y) => stitch(x, y) + rough[Math.floor(y * N) * N + Math.floor(x * N)]! * 0.35)), lean: 0.9, shade: 0.42 },
    { h: soften(field(grain), 1), lean: 0.42, shade: 0.12 },
    { h: level(field((x, y) => Math.max(Math.sin(x * TAU * 52), Math.sin(y * TAU * 52)))), lean: 0.16, shade: 0.08 },
    { h: level(soften(fibres, 1).map((v, i) => v + rough[i]! * 0.5)), lean: 0.75, shade: 0.5 },
  ];
  const data = new Uint8Array(N * N * 4 * LAYERS), byte = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));
  layers.forEach(({ h, lean, shade }, l) => { let mean = 0; for (const v of h) mean += v / h.length; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = (l * N * N + y * N + x) * 4; data[o] = byte(0.5 - (h[at(x + 1, y)]! - h[at(x - 1, y)]!) * lean); data[o + 1] = byte(0.5 - (h[at(x, y + 1)]! - h[at(x, y - 1)]!) * lean); data[o + 2] = byte(0.5 + (h[y * N + x]! - mean) * shade * 0.5); data[o + 3] = byte(0.5 - (h[y * N + x]! - mean) * 0.25); } });
  const t = new DataArrayTexture(data, N, N, LAYERS); t.format = RGBAFormat; t.type = UnsignedByteType; t.wrapS = t.wrapT = RepeatWrapping; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
