/**
 * Materials of the lamps for WebGPU. Two uniforms carry the hour and the weather: uNight and uRain, both 0..1.
 *
 * The beams are light that is added to the picture: MeshBasicNodeMaterial, additive, no depth written. Their shape is worked out from the
 * place on the sheet, so there is no picture to load and no edge to see. shapeOf() is the same sum in plain numbers, for tests and drawings.
 */
import { AdditiveBlending, MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { attribute, cameraPosition, exp, float, fract, length, max, min, mix, mx_noise_float, positionGeometry, positionWorld, smoothstep, uniform, uv, vec2, vec3, vertexColor } from 'three/tsl';
import { FADE_M, MODULE_NAME } from './sites.ts';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
export type FloatUniform = ReturnType<typeof uniform<'float'>>;

/** Light of the beam where it is brightest, before the colour. Red is 1 in every colour, so this is also the most red that is added. */
export const BEAM_LIGHT = 0.86;
/** What rain adds at the foot of the beam, as a share. Falling water catches the light there. */
export const RAIN_FOOT = 0.18;
/** Light on the ground, dry and in the rain, as shares of BEAM_LIGHT. */
export const POOL_LIGHT = { dry: 0.26, wet: 0.72 } as const;
/** No part of a sheet ever adds more than this, whatever the weather. Strong light nears it slowly, so that no flat patch shows. */
export const LIGHT_LIMIT = 0.95;
/** Emissive strength of the glass, between the lamps and right over one. */
export const LENS_LIGHT = { glass: 0.5, lamp: 2.4 } as const;
/** Number of lamps below the glass. */
export const LAMPS = 6;

/** Numbers of the shape, shared by the shader and by shapeOf(). Lengths in metres. */
const SHAPE = {
  /** The beam widens from the first share of its half width to the second. */ narrow: 0.4, wide: 0.92, opening: 0.55,
  /** It fades towards the top. */ fall: 1.2, body: 0.5, foot: 0.5, footFall: 2.2,
  /** A brighter core just over the lamp: its half width, and how fast it fades. */ core: 0.24, coreFall: 1.3, coreLight: 0.45,
  /** The light begins softly over the ground, and ends before the sides of the sheet. */ from: -0.12, rise: 0.36, side: 0.74,
  /** On the ground: half width, at most this share of the sheet, and reach before and behind the lamp. */ poolW: 0.42, poolShare: 0.52, poolV: 0.34, poolAt: 0.26,
} as const;

export interface Beam { readonly halfW: number; readonly height: number; readonly pool: number }
const soft = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Light on a sheet at x from -1 to 1 and t from 0 to 1, without grain, colour and distance. ground: the sheet on the ground. */
export function shapeOf(b: Beam, x: number, t: number, ground: boolean, night: number, rain: number): number {
  const side = 1 - soft(SHAPE.side, 1, Math.abs(x));
  const m = x * b.halfW;
  let light: number;
  if (ground) {
    const v = t * b.pool;
    light = Math.exp(-((m / Math.min(SHAPE.poolW, SHAPE.poolShare * b.halfW)) ** 2)) * Math.exp(-(((v - SHAPE.poolAt) / SHAPE.poolV) ** 2)) * (1 - soft(0.55, 1, t)) * (POOL_LIGHT.dry + (POOL_LIGHT.wet - POOL_LIGHT.dry) * rain);
  } else {
    const y = t * b.height;
    const w = b.halfW * (SHAPE.narrow + (SHAPE.wide - SHAPE.narrow) * t ** SHAPE.opening);
    const wash = Math.exp(-1.6 * (m / w) ** 2) * (1 - t) ** SHAPE.fall * (SHAPE.body + SHAPE.foot * Math.exp(-SHAPE.footFall * t));
    const core = Math.exp(-((m / SHAPE.core) ** 2)) * Math.exp(-SHAPE.coreFall * y) * SHAPE.coreLight;
    light = (wash + core) * soft(SHAPE.from, SHAPE.rise, y) * (1 - soft(0.8, 1, t)) * (1 + RAIN_FOOT * rain * Math.exp(-y));
  }
  return LIGHT_LIMIT * (1 - Math.exp((-light * side * BEAM_LIGHT) / LIGHT_LIMIT)) * night;
}

export interface UplightMaterials {
  readonly body: MeshStandardNodeMaterial;
  readonly lens: MeshStandardNodeMaterial;
  readonly wash: MeshBasicNodeMaterial;
  /** Strength of the lamps, 0 by day. */
  readonly uNight: FloatUniform;
  /** 0 dry, 1 in heavy rain. */
  readonly uRain: FloatUniform;
  dispose(): void;
}

/** Each lamp brings two values of its own: aTint, the colour of its light, and aBeam, half width and height of the beam and reach on the ground. */
export function createUplightMaterials(): UplightMaterials {
  const uNight = uniform(0);
  const uRain = uniform(0);
  const tint = attribute('aTint', 'vec3') as unknown as V3;

  const body = new MeshStandardNodeMaterial();
  body.name = MODULE_NAME + '.body_material';
  // roughness, metalness, grain of the stone, and how much light of the lamp the part throws back.
  const look = attribute('aSurface', 'vec4') as unknown as V4;
  const at = positionGeometry as unknown as V3;
  const speck = (mx_noise_float(at.mul(110)) as unknown as F).mul(0.2).add((mx_noise_float(at.mul(31)) as unknown as F).mul(0.1));
  const paint = (vertexColor() as unknown as V4).rgb.mul(speck.mul(look.z).add(1)) as unknown as V3;
  // Wet stone is darker and smoother.
  body.colorNode = paint.mul(float(1).sub(uRain.mul(look.z).mul(0.3))) as never;
  body.roughnessNode = look.x.mul(float(1).sub(uRain.mul(0.5))) as never;
  body.metalnessNode = look.y as never;
  body.emissiveNode = tint.mul(paint).mul(look.w).mul(uNight) as never;

  const lens = new MeshStandardNodeMaterial();
  lens.name = MODULE_NAME + '.lens_material';
  lens.metalness = 0;
  lens.roughness = 0.14;
  const glass = uv() as unknown as V2;
  const cell = vec2(fract(glass.x.mul(LAMPS)).sub(0.5).mul(1.7), glass.y.sub(0.5).mul(2)) as unknown as V2;
  const lamp = float(1).sub(smoothstep(0.12, 0.62, length(cell))) as unknown as F;
  // By day the lamps show as pale discs below dark glass. They do not shine.
  lens.colorNode = mix(vec3(0.03, 0.032, 0.036), vec3(0.13, 0.12, 0.095), lamp) as never;
  lens.emissiveNode = tint.mul(mix(float(LENS_LIGHT.glass), float(LENS_LIGHT.lamp), lamp)).mul(uNight) as never;

  const wash = new MeshBasicNodeMaterial();
  wash.name = MODULE_NAME + '.wash_material';
  wash.transparent = true;
  wash.depthWrite = false;
  wash.blending = AdditiveBlending;
  // Fog would add its own colour a second time.
  wash.fog = false;
  const part = attribute('aPart', 'vec3') as unknown as V3;
  const beam = attribute('aBeam', 'vec3') as unknown as V3;
  // The same sum as shapeOf().
  const t = part.y.clamp(0, 1) as unknown as F;
  const m = part.x.mul(beam.x) as unknown as F;
  const side = float(1).sub(smoothstep(SHAPE.side, 1, part.x.abs()));
  const bell = (d: F, w: number | F): F => exp(d.div(w as never).pow2().negate()) as unknown as F;
  const y = t.mul(beam.y) as unknown as F;
  const w = beam.x.mul(mix(float(SHAPE.narrow), float(SHAPE.wide), t.pow(SHAPE.opening))) as unknown as F;
  const spread = bell(m.mul(Math.sqrt(1.6)) as unknown as F, w).mul(float(1).sub(t).pow(SHAPE.fall)).mul(exp(t.mul(-SHAPE.footFall)).mul(SHAPE.foot).add(SHAPE.body));
  const core = bell(m, SHAPE.core).mul(exp(y.mul(-SHAPE.coreFall))).mul(SHAPE.coreLight);
  const wall = spread.add(core).mul(smoothstep(SHAPE.from, SHAPE.rise, y)).mul(float(1).sub(smoothstep(0.8, 1, t))).mul(exp(y.negate()).mul(uRain).mul(RAIN_FOOT).add(1));
  const pool = bell(m, min(beam.x.mul(SHAPE.poolShare), SHAPE.poolW) as unknown as F).mul(bell(t.mul(beam.z).sub(SHAPE.poolAt) as unknown as F, SHAPE.poolV)).mul(float(1).sub(smoothstep(0.55, 1, t))).mul(mix(float(POOL_LIGHT.dry), float(POOL_LIGHT.wet), uRain));
  const light = float(1).sub(exp(mix(wall, pool, part.z).mul(side).mul(-BEAM_LIGHT / LIGHT_LIMIT))).mul(LIGHT_LIMIT);
  // Rough stone takes the grazing light unevenly. The grain only takes away, so that the limit holds.
  const place = positionWorld as unknown as V3;
  const grain = (mx_noise_float(place.mul(vec3(3.1, 5.3, 3.1))) as unknown as F).mul(0.6).add((mx_noise_float(place.mul(17)) as unknown as F).mul(0.4)).mul(0.5).add(0.5);
  const away = length(place.xz.sub((cameraPosition as unknown as V3).xz));
  const near = float(1).sub(smoothstep(FADE_M[0], FADE_M[1], away));
  wash.colorNode = tint as never;
  wash.opacityNode = max(light.mul(mix(float(1), grain.clamp(0, 1), 0.3)).mul(near).mul(uNight), 0) as never;

  return {
    body, lens, wash, uNight, uRain,
    dispose() {
      body.dispose();
      lens.dispose();
      wash.dispose();
    },
  };
}
