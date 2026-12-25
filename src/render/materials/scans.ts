import { DataArrayTexture, LinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat, SRGBColorSpace } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import type { AssetPort } from '../../contracts/assets.ts';
import { LAYER_COUNT } from './surfaces.ts';

/** One flat colour in every layer, bound until the scans have arrived. */
export function blankArray(px: readonly [number, number, number, number], colour: boolean): DataArrayTexture {
  const d = new Uint8Array(LAYER_COUNT * 4); for (let i = 0; i < LAYER_COUNT; i++) d.set(px, i * 4);
  const t = new DataArrayTexture(d, 1, 1, LAYER_COUNT); t.format = RGBAFormat; t.colorSpace = colour ? SRGBColorSpace : NoColorSpace; t.minFilter = t.magFilter = LinearFilter; t.wrapS = t.wrapT = RepeatWrapping; t.needsUpdate = true; return t;
}
export async function loadScans(assets: AssetPort): Promise<{ albedo: Texture; detail: Texture }> {
  const [albedo, detail] = await Promise.all(['albedo', 'detail'].map((n) => assets.load<Texture>(`env.scans.${n}.1k`)));
  for (const t of [albedo, detail]) { t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; const n = (t.image as { depth?: number }).depth; if (n !== LAYER_COUNT) throw new Error(`surface scans have ${n} layers, expected ${LAYER_COUNT}`); }
  return { albedo, detail };
}
