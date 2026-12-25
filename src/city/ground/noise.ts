/** Pattern noise shared by the ground and the plants that grow on it. */
const hash2 = (x: number, z: number): number => { let h = Math.imul(x, 374761393) + Math.imul(z, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Smooth value noise, 0..1. */
export const noise = (x: number, z: number): number => {
  const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
  return (hash2(i, j) * (1 - s) + hash2(i + 1, j) * s) * (1 - t) + (hash2(i, j + 1) * (1 - s) + hash2(i + 1, j + 1) * s) * t;
};
/** Metres across the road that fit into aWear.z, and the width of a lane. */
export const ACROSS = 32, LANE = 3.1;
export const acrossToWear = (o: number): number => Math.max(0, Math.min(1, o / ACROSS + 0.5));
