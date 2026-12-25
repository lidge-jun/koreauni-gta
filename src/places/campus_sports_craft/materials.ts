/** Four materials, all lit by the sun and lamps of the game. Night, rain and time reach them through one uniform. */
import { DoubleSide, MeshStandardNodeMaterial, Vector3 } from 'three/webgpu';
import type { Node, Texture } from 'three/webgpu';
import { attribute, faceDirection, float, floor, fract, frontFacing, fwidth, max, min, mix, normalGeometry, positionLocal, sin, texture, transformNormalToView, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { LayerName } from './parts.ts';
import { MODULE_NAME } from './sites.ts';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;

/** How strongly the boards shine in the middle of the night. Enough to read them, too little to light anything. */
export const SIGN_GLOW = 0.42;
/** Night value at which the boards begin to shine. */
export const DUSK = 0.35;
/** Wet cloth is heavy and swings by this share less. */
export const WET_CALM = 0.6;
/** Angular speeds of the two waves, radians per second. Multiples of 0.1, so that the wind repeats after WIND_PERIOD_S without a jump. */
export const WAVES = [{ speed: 3.4, share: 0.72 }, { speed: 5.9, share: 0.28 }] as const;
/** Angular speed of the gusts and the share by which they weaken the wind. */
export const GUST = { speed: 0.5, share: 0.35 } as const;
export const WIND_PERIOD_S = 20 * Math.PI;

/** Anything that is not a number counts as nothing. */
export const share01 = (v: number | undefined): number => (v !== undefined && v > 0 ? Math.min(1, v) : 0);
/** 0 by day, 1 at night, rising softly from DUSK on. */
export function lightStrength(night: number | undefined): number {
  const t = Math.min(1, Math.max(0, (share01(night) - DUSK) / (0.8 - DUSK)));
  return t * t * (3 - 2 * t);
}
/** Seconds for the wind after another frame. Long pauses count as a tenth of a second. */
export function nextSeconds(seconds: number, frameDt: number): number {
  const t = seconds + (frameDt > 0 ? Math.min(0.1, frameDt) : 0);
  return t >= WIND_PERIOD_S ? t - WIND_PERIOD_S : t;
}
/** How far cloth swings along its normal, metres. The vertex shader below does the same. */
export function swingAt(reach: number, phase: number, seconds: number, wet: number): number {
  const wave = WAVES.reduce((n, w, i) => n + Math.sin(phase * (1 + i * 0.7) - seconds * w.speed) * w.share, 0);
  const gust = 1 - GUST.share * (0.5 + 0.5 * Math.sin(seconds * GUST.speed + phase * 0.1));
  return reach * wave * gust * (1 - WET_CALM * wet);
}

export interface SportsMaterials {
  readonly layers: Readonly<Record<LayerName, MeshStandardNodeMaterial>>;
  /** x: strength of the boards, y: wetness, z: seconds of the wind. Written in place, because a uniform of one number makes an object each time. */
  readonly air: Vector3;
  /** The same three values as the shaders read them. */
  readonly night: F;
  readonly wet: F;
  readonly seconds: F;
  dispose(): void;
}

export function createMaterials(atlas: Texture): SportsMaterials {
  const air = new Vector3();
  const { x: night, y: wet, z: seconds } = uniform(air).setName('sportsAir') as unknown as { x: F; y: F; z: F };
  const of = <T extends F | V2 | V3>(name: string, type: 'float' | 'vec2' | 'vec3'): T => attribute(name, type) as unknown as T;
  const make = (name: LayerName, more: ConstructorParameters<typeof MeshStandardNodeMaterial>[0] = {}): MeshStandardNodeMaterial =>
    new MeshStandardNodeMaterial({ name: MODULE_NAME + '.' + name, ...more });
  const damp = float(1).sub(wet.mul(0.22)) as unknown as F;
  const slick = float(1).sub(wet.mul(0.42)) as unknown as F;

  const body = make('body');
  const finish = of<V2>('aFinish', 'vec2');
  body.colorNode = of<V3>('color', 'vec3').mul(damp) as never;
  body.roughnessNode = finish.x.mul(slick) as never;
  body.metalnessNode = finish.y as never;

  // forceSinglePass: three.js would otherwise draw see-through cloth twice, back and front.
  const net = make('net', { roughness: 0.8, metalness: 0, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true });
  const look = of<V2>('aNet', 'vec2');
  // Share of a pixel that threads cover, worked out exactly, so that far nets turn into a faint veil without flicker.
  const cells = (uv() as unknown as V2).div(look.x) as unknown as V2;
  const wide = max(fwidth(cells), vec2(0.0001)) as unknown as V2;
  const thick = look.y;
  const covered = (p: V2): V2 => floor(p).mul(thick).add(min(fract(p), vec2(thick) as never)) as unknown as V2;
  const lines = covered(cells.add(wide.mul(0.5)) as unknown as V2).sub(covered(cells.sub(wide.mul(0.5)) as unknown as V2)).div(wide) as unknown as V2;
  net.colorNode = of<V3>('color', 'vec3').mul(damp) as never;
  net.opacityNode = float(1).sub(float(1).sub(lines.x).mul(float(1).sub(lines.y))).clamp(0, 1).mul(0.92) as never;

  const flags = make('flags', { roughness: 0.82, metalness: 0, side: DoubleSide });
  const wind = of<V2>('aWind', 'vec2');
  const calm = float(1).sub(wet.mul(WET_CALM)) as unknown as F;
  const gust = float(1).sub(sin(seconds.mul(GUST.speed).add(wind.y.mul(0.1))).mul(0.5).add(0.5).mul(GUST.share)) as unknown as F;
  const angle = (i: 0 | 1): F => wind.y.mul(1 + i * 0.7).sub(seconds.mul(WAVES[i].speed)) as unknown as F;
  const wave = sin(angle(0)).mul(WAVES[0].share).add(sin(angle(1)).mul(WAVES[1].share)) as unknown as F;
  const across = normalGeometry as unknown as V3;
  const push = wind.x.mul(wave).mul(gust).mul(calm) as unknown as F;
  flags.positionNode = (positionLocal as unknown as V3).add(across.mul(push)) as never;
  // The folds catch the light: the normal leans with the slope of the wave.
  const slope = sin(angle(0).add(Math.PI / 2)).mul(wind.x).mul(calm).mul(4.5) as unknown as F;
  const along = vec3(across.z, 0, across.x.negate()) as unknown as V3;
  // Which side is seen is known only to the fragment shader, so that comes after the varying.
  flags.normalNode = transformNormalToView(across.sub(along.mul(slope)).normalize() as never).toVarying().normalize().mul(faceDirection) as never;
  const at = uv() as unknown as V2;
  const readable = vec2(frontFacing.select(at.x, of<F>('aMirror', 'float').sub(at.x)) as never, at.y);
  flags.colorNode = (texture(atlas, readable as never) as unknown as { rgb: V3 }).rgb.mul(damp) as never;

  const signs = make('signs', { roughness: 0.6, metalness: 0 });
  const picture = (texture(atlas, uv()) as unknown as { rgb: V3 }).rgb;
  signs.colorNode = picture.mul(damp) as never;
  signs.roughnessNode = mix(float(0.6), float(0.32), wet) as never;
  signs.emissiveNode = picture.mul(night.mul(SIGN_GLOW)) as never;

  const layers = { body, net, flags, signs };
  return { layers, air, night, wet, seconds, dispose() { for (const m of Object.values(layers)) m.dispose(); } };
}
