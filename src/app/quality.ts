import type { QualityPort, QualitySettings, QualityTier } from '../contracts/quality.ts';

export const QUALITY: Record<QualityTier, QualitySettings> = {
  low: { tier: 'low', renderScale: 0.67, maxPixelRatio: 1, shadowCascades: 1, shadowMapSize: 1024, shadowDistance: 60, lod0Distance: 80, lod1Distance: 260, maxVehicles: 30, maxPeds: 60, propDensity: 0.4, ao: false, ssr: false, ssgi: false, taa: false, bloom: true, volumetrics: false },
  medium: { tier: 'medium', renderScale: 0.77, maxPixelRatio: 1.5, shadowCascades: 2, shadowMapSize: 2048, shadowDistance: 110, lod0Distance: 120, lod1Distance: 360, maxVehicles: 50, maxPeds: 120, propDensity: 0.7, ao: true, ssr: true, ssgi: false, taa: true, bloom: true, volumetrics: false },
  high: { tier: 'high', renderScale: 1, maxPixelRatio: 1.5, shadowCascades: 3, shadowMapSize: 2048, shadowDistance: 160, lod0Distance: 160, lod1Distance: 450, maxVehicles: 80, maxPeds: 200, propDensity: 1, ao: true, ssr: true, ssgi: true, taa: true, bloom: true, volumetrics: true },
  ultra: { tier: 'ultra', renderScale: 1, maxPixelRatio: 2, shadowCascades: 3, shadowMapSize: 4096, shadowDistance: 220, lod0Distance: 220, lod1Distance: 600, maxVehicles: 80, maxPeds: 200, propDensity: 1, ao: true, ssr: true, ssgi: true, taa: true, bloom: true, volumetrics: true },
};
export function createQuality(initial: QualityTier): QualityPort {
  let current = QUALITY[initial];
  const listeners = new Set<(q: Readonly<QualitySettings>) => void>();
  return {
    get current() { return current; },
    set(t) { if (t !== current.tier) { current = QUALITY[t]; for (const f of listeners) f(current); } },
    onChange(f) { listeners.add(f); return () => { listeners.delete(f); }; },
  };
}
