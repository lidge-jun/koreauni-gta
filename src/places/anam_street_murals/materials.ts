/** Paint on masonry, lit by the sun and lamps of the game. Night and rain reach it through one uniform. */
import { MeshStandardNodeMaterial, Vector2 } from 'three/webgpu';
import type { Node, Texture } from 'three/webgpu';
import { attribute, float, fwidth, max, min, mix, mx_noise_float, positionWorld, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import { ART, ATLAS_H, ATLAS_W, CELL, COLUMNS } from './atlas.ts';
import { MODULE_NAME } from './sites.ts';
import type { WallKind } from './sites.ts';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** Light of the street lamps that the paint throws back in the middle of the night. Paint does not shine, so this stays low. */
export const NIGHT_GLOW = 0.075;
/** Colour of that light. No part exceeds 1, so NIGHT_GLOW is the most that a mural can emit. */
export const LAMP_TINT = [1, 0.86, 0.66] as const;
/** Night value at which it begins. */
export const DUSK = 0.35;
/** Width over which the paint runs out into the wall, metres. */
export const EDGE_M = 0.16;
/** Dry and soaked. */
export const ROUGHNESS = [0.93, 0.42] as const;
/** Share of the colour that is left on a soaked wall. */
export const WET_SHADE = 0.62;
/** Coat of paint where nothing has worn it. The wall below shows through the rest. */
export const COAT = 0.94;
/** Size of the pores in the plaster and of the sand in it, metres. */
export const PORE_M = 0.028;
export const GRIT_M = 0.0075;
/** How much of the coat has gone in the pores of each kind of wall. */
export const WEAR: Readonly<Record<WallKind, number>> = { plaster: 0.2, brick: 0.3, stone: 0.22 };

/** Brick courses of the city's wall scan: their height, and where the first joint above height 0 lies, as a share of a course. */
export const COURSE = { height: 0.07, joint: 0.082 } as const;
/** What the shader needs to know of a wall in one number: its wear, and 1 more where bricks show. */
export const wallCode = (wall: WallKind): number => WEAR[wall] + (wall === 'brick' ? 1 : 0);

/** Anything that is not a number counts as nothing. */
export const share01 = (v: number | undefined): number => (v !== undefined && v > 0 ? Math.min(1, v) : 0);
/** 0 by day, 1 at night, rising softly from DUSK on. */
export function lightStrength(night: number | undefined): number {
  const t = Math.min(1, Math.max(0, (share01(night) - DUSK) / (0.8 - DUSK)));
  return t * t * (3 - 2 * t);
}

export interface MuralMaterials {
  readonly paint: MeshStandardNodeMaterial;
  /** x: light of the lamps, y: wetness. Written in place, because a uniform of one number makes an object each time. */
  readonly air: Vector2;
  /** The same two values as the shader reads them. */
  readonly night: F;
  readonly wet: F;
  dispose(): void;
}

export function createMaterials(atlas: Texture): MuralMaterials {
  const air = new Vector2();
  const { x: night, y: wet } = uniform(air).setName('streetMuralAir') as unknown as { x: F; y: F };

  // The wall behind stays the wall: paint is blended over it, writes no depth and is drawn after it.
  const paint = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.paint', metalness: 0, transparent: true, depthWrite: false });
  // aLook: number of the design, width and height of the mural in metres, wallCode() of the wall.
  const look = attribute('aLook', 'vec4') as unknown as V4;
  const at = uv() as unknown as V2;
  const size = look.yz as unknown as V2;
  const metres = at.mul(size) as unknown as V2;

  // Walls that are less wide than the picture lose its sides, in equal parts.
  const design = look.x.add(0.5).floor() as unknown as F;
  const row = design.div(COLUMNS).floor() as unknown as F;
  const column = design.sub(row.mul(COLUMNS)) as unknown as F;
  const crop = min(float(1), size.x.div(size.y).div(ART.w / ART.h)) as unknown as F;
  const across = at.x.sub(0.5).mul(crop).add(0.5) as unknown as F;
  const spot = vec2(
    column.mul(CELL.w).add(ART.x).add(across.mul(ART.w)).div(ATLAS_W) as never,
    float(1).sub(row.mul(CELL.h).add(ART.y).add(float(1).sub(at.y).mul(ART.h)).div(ATLAS_H)) as never,
  );
  const picture = (texture(atlas, spot as never) as unknown as { rgb: V3 }).rgb;

  // Grain of the wall, in metres: clouds of the roller, pores of the plaster, and streaks where rain runs down.
  const on = vec2(metres.x.add(look.x.mul(17.3)) as never, positionWorld.y as never) as unknown as V2;
  const cloud = mx_noise_float(on.mul(2.3) as never) as unknown as F;
  // Grains thinner than two pixels would sparkle, so they give way to the plain coat before that.
  const pixel = max(fwidth(on.x), fwidth(on.y)) as unknown as F;
  const seen = (grain: number): F => smoothstep(grain * 0.5, grain * 0.17, pixel) as unknown as F;
  const pores = mx_noise_float(on.mul(1 / PORE_M) as never).mul(seen(PORE_M)) as unknown as F;
  const grit = mx_noise_float(on.mul(vec2(1 / GRIT_M, 0.8 / GRIT_M)) as never).mul(seen(GRIT_M)) as unknown as F;
  const run = mx_noise_float(on.mul(vec2(7.5, 0.7)) as never) as unknown as F;
  const worn = smoothstep(-0.05, 0.75, pores.mul(0.62).add(cloud.mul(0.5)).add(grit.mul(0.3))) as unknown as F;

  // Joints of the bricks below, at the very heights where the wall has them.
  const course = positionWorld.y.div(COURSE.height).sub(COURSE.joint) as unknown as F;
  const joint = smoothstep(0.17, 0.06, course.add(0.5).fract().sub(0.5).abs()).mul(seen(COURSE.height)).mul(look.w.floor()) as unknown as F;

  // The rim wavers like paint that was rolled up to a taped line and has faded since. At the very edge nothing is left.
  const rim = min(min(metres.x, size.x.sub(metres.x)), min(metres.y, size.y.sub(metres.y))) as unknown as F;
  const fade = smoothstep(0, EDGE_M, rim.add(cloud.mul(0.05)).add(pores.mul(0.02))).mul(smoothstep(0, 0.035, rim)) as unknown as F;

  const tone = float(1).add(cloud.mul(0.09)).add(pores.mul(0.07)).add(grit.mul(0.06)).sub(run.max(0).mul(0.1)).mul(float(1).sub(joint.mul(0.2))) as unknown as F;
  paint.colorNode = picture.mul(tone).mul(mix(float(1), float(WET_SHADE), wet)) as never;
  paint.opacityNode = fade.mul(float(COAT).sub(worn.mul(look.w.fract())).sub(joint.mul(0.14))) as never;
  paint.roughnessNode = mix(float(ROUGHNESS[0]), float(ROUGHNESS[1]), wet).add(pores.mul(0.05)) as never;
  // Lamps hang above the street, so the upper part catches more. A picture is at most 1, and so is every factor here.
  paint.emissiveNode = picture.mul(vec3(...LAMP_TINT)).mul(night.mul(NIGHT_GLOW)).mul(mix(float(0.55), float(1), at.y)) as never;

  return { paint, air, night, wet, dispose() { paint.dispose(); } };
}
