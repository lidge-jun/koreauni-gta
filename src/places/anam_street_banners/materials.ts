/** Steel and cloth, both lit by the sun and lamps of the game. Night, rain and time reach them through one uniform. */
import { DoubleSide, MeshStandardNodeMaterial, Vector3 } from 'three/webgpu';
import type { Node, Texture } from 'three/webgpu';
import { attribute, cos, faceDirection, float, frontFacing, mix, normalGeometry, positionLocal, sin, texture, transformNormalToView, uniform, uv, vec2, vec3 } from 'three/tsl';
import { ART, ATLAS_H, ATLAS_W, COLUMN_W } from './atlas.ts';
import { CLOTH, MODULE_NAME } from './sites.ts';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** Light of the street lamps that the cloth throws back in the middle of the night. Enough to read it, too little to dazzle. */
export const NIGHT_GLOW = 0.16;
/** Night value at which it begins. */
export const DUSK = 0.35;
/** The farthest that cloth swings along its normal, metres. */
export const SWING_M = 0.07;
/** Share of the swing at the edge beside the post. The outer edge has all of it. */
export const INNER_SHARE = 0.35;
/** Wet cloth is heavy and swings by this share less. */
export const WET_CALM = 0.65;
/** Phase across the cloth and up it, radians. */
const ACROSS = 1.7;
const UP = 2.4;
/** Angular speeds, radians per second. Multiples of 0.1, so that the wind repeats after WIND_PERIOD_S without a jump. */
export const WAVES = [{ speed: 2.1, turns: 1, share: 0.7 }, { speed: 3.7, turns: 1.7, share: 0.3 }] as const;
export const GUST = { speed: 0.4, share: 0.4 } as const;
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
/** How far a point of the cloth swings, metres. u: 0 beside the post, 1 outside. v: 0 at the lower arm, 1 at the upper. The shader does the same. */
export function swingAt(u: number, v: number, phase: number, seconds: number, wet: number): number {
  const reach = SWING_M * Math.sin(Math.PI * v) * (INNER_SHARE + (1 - INNER_SHARE) * u);
  const wave = WAVES.reduce((n, w) => n + Math.sin((u * ACROSS + v * UP + phase) * w.turns - seconds * w.speed) * w.share, 0);
  const gust = 1 - GUST.share * (0.5 + 0.5 * Math.sin(seconds * GUST.speed + phase));
  return reach * wave * gust * (1 - WET_CALM * wet);
}

export interface BannerMaterials {
  readonly brackets: MeshStandardNodeMaterial;
  readonly cloths: MeshStandardNodeMaterial;
  /** x: glow of the cloth, y: wetness, z: seconds of the wind. Written in place, because a uniform of one number makes an object each time. */
  readonly air: Vector3;
  /** The same three values as the shaders read them. */
  readonly night: F;
  readonly wet: F;
  readonly seconds: F;
  dispose(): void;
}

export function createMaterials(atlas: Texture): BannerMaterials {
  const air = new Vector3();
  const { x: night, y: wet, z: seconds } = uniform(air).setName('streetBannerAir') as unknown as { x: F; y: F; z: F };
  const damp = float(1).sub(wet.mul(0.22)) as unknown as F;

  // aPost: direction of the arm on the map (x, z), radius of the post at the lower and at the upper clamp.
  const brackets = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.brackets', color: 0x8d9599, metalness: 0.75 });
  const post = attribute('aPost', 'vec4') as unknown as V4;
  const push = attribute('aPush', 'vec3') as unknown as V3;
  const radius = mix(post.z, post.w, push.z) as unknown as F;
  brackets.positionNode = (positionLocal as unknown as V3).add(vec3(post.x.mul(push.x).sub(post.y.mul(push.y)), 0, post.y.mul(push.x).add(post.x.mul(push.y))).mul(radius)) as never;
  brackets.roughnessNode = mix(float(0.42), float(0.2), wet) as never;

  // aLook: direction of the arm on the map (x, z), number of the design, phase of the wind.
  const cloths = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.cloths', metalness: 0, side: DoubleSide });
  const look = attribute('aLook', 'vec4') as unknown as V4;
  const at = uv() as unknown as V2;
  const arm = vec3(look.x, 0, look.y) as unknown as V3;
  const front = vec3(look.y.negate(), 0, look.x) as unknown as V3;
  const phase = at.x.mul(ACROSS).add(at.y.mul(UP)).add(look.w) as unknown as F;
  const angle = (i: 0 | 1): F => phase.mul(WAVES[i].turns).sub(seconds.mul(WAVES[i].speed)) as unknown as F;
  const wave = sin(angle(0)).mul(WAVES[0].share).add(sin(angle(1)).mul(WAVES[1].share)) as unknown as F;
  const steep = cos(angle(0)).mul(WAVES[0].share * WAVES[0].turns).add(cos(angle(1)).mul(WAVES[1].share * WAVES[1].turns)) as unknown as F;
  const gust = float(1).sub(sin(seconds.mul(GUST.speed).add(look.w)).mul(0.5).add(0.5).mul(GUST.share)) as unknown as F;
  const force = gust.mul(float(1).sub(wet.mul(WET_CALM))).mul(SWING_M) as unknown as F;
  const hold = sin(at.y.mul(Math.PI)) as unknown as F;
  const free = at.x.mul(1 - INNER_SHARE).add(INNER_SHARE) as unknown as F;
  cloths.positionNode = (positionLocal as unknown as V3).add(front.mul(hold.mul(free).mul(wave).mul(force))) as never;
  // The folds catch the light: the normal leans with the slope of the swing across the cloth and up it.
  const slopeU = hold.mul(wave.mul(1 - INNER_SHARE).add(free.mul(steep).mul(ACROSS))).mul(force).div(CLOTH.width) as unknown as F;
  const slopeV = free.mul(cos(at.y.mul(Math.PI)).mul(Math.PI).mul(wave).add(hold.mul(steep).mul(UP))).mul(force).div(CLOTH.height) as unknown as F;
  const flat = normalGeometry as unknown as V3;
  const still = arm.mul(flat.x).add(front.mul(flat.z)).add(vec3(0, flat.y, 0)) as unknown as V3;
  const lean = still.sub(arm.mul(slopeU)).sub(vec3(0, slopeV, 0)) as unknown as V3;
  // Which side is seen is known only to the fragment shader, so that comes after the varying.
  cloths.normalNode = transformNormalToView(lean.normalize() as never).toVarying().normalize().mul(faceDirection) as never;

  // Both sides are printed: seen from behind, the picture is turned round within its own column.
  const across = frontFacing.select(at.x, float(1).sub(at.x)) as unknown as F;
  const column = look.z.add(0.5).floor() as unknown as F;
  const spot = vec2(
    column.mul(COLUMN_W).add(ART.x).add(across.mul(ART.w)).div(ATLAS_W) as never,
    float(1).sub(float(ART.y).add(float(1).sub(at.y).mul(ART.h)).div(ATLAS_H)) as never,
  );
  const picture = (texture(atlas, spot as never) as unknown as { rgb: V3 }).rgb;
  cloths.colorNode = picture.mul(damp) as never;
  cloths.roughnessNode = mix(float(0.84), float(0.55), wet) as never;
  // The lamp hangs above, so the upper end is brighter.
  cloths.emissiveNode = picture.mul(night.mul(NIGHT_GLOW)).mul(mix(float(0.6), float(1), at.y)) as never;

  return { brackets, cloths, air, night, wet, seconds, dispose() { brackets.dispose(); cloths.dispose(); } };
}
