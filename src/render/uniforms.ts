import { Color, Vector3 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { renderGroup, uniform as single } from 'three/tsl';

/** Shared by all draws of a render, so it is written once and not per mesh. */
export const uniform = ((v: never) => single(v).setGroup(renderGroup)) as unknown as typeof single;

/** The typings keep colours apart from vec3, although every shader treats them the same. */
export const colour = (r: number, g: number, b: number): Node<'vec3'> & { value: Color } => uniform(new Color(r, g, b)) as unknown as Node<'vec3'> & { value: Color };

/** Values every material, light and effect reads. module.ts writes them once per frame. */
export const U = {
  /** seconds of drawn time, for rain and water */ time: uniform(0),
  /** 0..1 water on surfaces open to the sky */ wet: uniform(0),
  /** 0..1 */ rain: uniform(0),
  /** 0 by day, 1 when street and shop lights carry the scene */ night: uniform(0),
  /** towards the sun, or towards the moon when the sun is down */ sunDir: uniform(new Vector3(0, 1, 0)),
  /** light arriving from the sun or moon on a surface facing it, linear */ sunColour: colour(1, 1, 1),
  /** radiance of streets and walls that hide part of the sky, linear */ bounce: colour(0.1, 0.1, 0.1),
  /** sky light multiplier: the picture of the sky is stored once and scaled by the weather */ sky: uniform(1),
  /** light of the whole town and the last daylight, scattered back by haze: reaches matt surfaces that see the sky */ fill: colour(0, 0, 0),
  /** 0..1, strength of the grain and relief that only show within a few steps */ micro: uniform(1),
  fogColour: colour(0.5, 0.55, 0.6),
  /** extinction per metre at street level */ fogDensity: uniform(0.0008),
  /** how much fog glows towards the sun */ fogSun: uniform(0),
  /** how much the light sets for day, dusk and night count */ sets: uniform(new Vector3(1, 0, 0)),
};
