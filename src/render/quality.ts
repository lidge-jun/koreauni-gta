import type { QualitySettings } from '../contracts/quality.ts';

/** What each quality step switches on, derived from the shared settings. Costs are listed in 004_render_lab.md. */
export interface Effects {
  antialias: 'fxaa' | 'taau' | 'traa'; /** normals, roughness and motion before the picture; needed by everything below */ prepass: boolean;
  occlusion: 'none' | 'gtao' | 'ssgi'; bounceSlices: number;
  /** mirror images of what is on the screen */ reflections: boolean; /** 0..1, how finely their rays are followed */ rayQuality: number;
  /** short shadows from the depth picture where things touch the ground */ contact: boolean; /** clear shop windows mirror the street */ glass: boolean; /** 0..1 */ micro: number; /** lamps with a halo in damp air */ halos: number;
  shafts: boolean; motionBlur: boolean; bloom: boolean; bloomScale: number; sharpen: number;
  /** street lamps and signs that light their surroundings outside the baked streets */ lamps: number;
}
/** Megapixels: the most that is shown on the canvas, and what the picture may cost before the temporal pass brings it to the size of the canvas. */
const PIXELS = { low: { shown: 0, drawn: 0 }, medium: { shown: 9.4, drawn: 2 }, high: { shown: 9.4, drawn: 2.08 }, ultra: { shown: 9.4, drawn: 4.2 } } as const;
/** Below half the pixels each way the temporal pass has too little to work with. */
const LEAST = 0.5;
export interface Resolution { /** canvas pixels per CSS pixel */ ratio: number; /** share of the canvas that is really drawn */ scale: number }
/** A window that is minimised has no size, and some displays do not say how dense they are. No number is not above 0 either. */
const sure = (v: number, otherwise: number): number => (v > 0 ? v : otherwise);
/**
 * A 4K or ultrawide display has up to eight times the pixels of a 1080p window. The canvas keeps the sharpness of the display, and the
 * picture behind it stays at a size the graphics card can draw 60 times a second. Without a temporal pass there is only one size.
 */
export function resolutionOf(q: Readonly<QualitySettings>, width: number, height: number, display: number): Resolution {
  width = sure(width, 1); height = sure(height, 1); display = sure(display, 1);
  if (!q.taa) return { ratio: Math.min(display, q.maxPixelRatio) * q.renderScale, scale: 1 };
  const { shown, drawn } = PIXELS[q.tier], area = Math.max(1, width * height) / 1e6, ratio = Math.min(display, Math.max(1, Math.sqrt(shown / area))), scale = Math.min(q.renderScale, Math.max(LEAST, Math.sqrt(drawn / (area * ratio * ratio)))); return { ratio, scale };
}
export function effectsOf(q: Readonly<QualitySettings>, /** see Resolution */ scale = q.renderScale): Effects {
  const upscaled = q.taa && scale < 1, prepass = q.taa || q.ao || q.ssr || q.ssgi;
  return {
    antialias: !q.taa ? 'fxaa' : upscaled ? 'taau' : 'traa', prepass,
    occlusion: q.ssgi ? 'ssgi' : q.ao ? 'gtao' : 'none', bounceSlices: q.tier === 'ultra' ? 2 : 1,
    reflections: q.ssr, rayQuality: q.tier === 'medium' ? 0.5 : 0.7,
    contact: q.ao && prepass, glass: q.ssgi && q.taa, micro: { low: 0, medium: 0.6, high: 1, ultra: 1 }[q.tier], halos: { low: 0, medium: 60, high: 160, ultra: 240 }[q.tier],
    shafts: q.volumetrics, motionBlur: q.tier === 'high' || q.tier === 'ultra', bloom: q.bloom, bloomScale: q.tier === 'low' ? 0.25 : 0.5, sharpen: q.taa ? 0.35 : 0,
    lamps: { low: 32, medium: 72, high: 128, ultra: 192 }[q.tier],
  };
}
