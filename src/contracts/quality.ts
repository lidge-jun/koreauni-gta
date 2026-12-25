export const QUALITY_TIERS = ['low', 'medium', 'high', 'ultra'] as const;
export type QualityTier = (typeof QUALITY_TIERS)[number];
export interface QualitySettings {
  tier: QualityTier; /** 0.5..1 of the display resolution */ renderScale: number; maxPixelRatio: number;
  shadowCascades: 0 | 1 | 2 | 3; shadowMapSize: 1024 | 2048 | 4096; /** metres */ shadowDistance: number;
  /** metres */ lod0Distance: number; lod1Distance: number;
  maxVehicles: number; maxPeds: number; /** 0..1 */ propDensity: number;
  ao: boolean; ssr: boolean; ssgi: boolean; taa: boolean; bloom: boolean; volumetrics: boolean;
}
export interface QualityPort {
  readonly current: Readonly<QualitySettings>;
  set(t: QualityTier): void;
  onChange(f: (q: Readonly<QualitySettings>) => void): () => void;
}
