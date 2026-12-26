/** Two materials, both lit by the sun and lamps of the game. Clock, night and rain reach them through one uniform. */
import { Color, MeshStandardNodeMaterial, Vector3 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { attribute, clamp, float, floor, fract, fwidth, max, mix, mod, smoothstep, step, uniform, uv, varying, vec2, vec3 } from 'three/tsl';
import { levels, RAMP_S } from './cycle.ts';
import type { Maths } from './cycle.ts';
import { MODULE_NAME } from './sites.ts';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

export const GREEN = 0x18e070;
export const RED = 0xff2a3c;
/** Light of a lit bar by day, and what a dark night and a soaked pavement add to it. The tone curve of the game bleaches much brighter colours. */
export const DAY_GLOW = 0.8, NIGHT_GAIN = 0.5, WET_GAIN = 0.4;
/** Values of environment.night and environment.wetness from which on the strips get brighter, and at which they reach their full light. */
export const NIGHT_FROM = 0.3, NIGHT_FULL = 0.7, WET_FROM = 0.2, WET_FULL = 0.6;

/** Anything that is not a number counts as nothing. */
export const share01 = (v: number | undefined): number => (v !== undefined && v > 0 ? Math.min(1, v) : 0);
const rise = (v: number | undefined, from: number, full: number): number => { const t = Math.min(1, Math.max(0, (share01(v) - from) / (full - from))); return t * t * (3 - 2 * t); };
export const glowOf = (night: number | undefined, wetness: number | undefined): number => DAY_GLOW + NIGHT_GAIN * rise(night, NIGHT_FROM, NIGHT_FULL) + WET_GAIN * rise(wetness, WET_FROM, WET_FULL);
/** Cover of the light on the paving right behind a strip. None on a dry day. */
export const NIGHT_SPILL = 0.16, WET_SPILL = 0.26;
export const spillOf = (night: number | undefined, wetness: number | undefined): number => NIGHT_SPILL * rise(night, NIGHT_FROM, NIGHT_FULL) + WET_SPILL * rise(wetness, WET_FROM, WET_FULL);

const n = (v: F | number): F => (typeof v === 'number' ? float(v) : v) as unknown as F;
const NODES: Maths<F> = {
  plus: (a, b) => a.add(n(b)) as unknown as F, minus: (a, b) => n(a).sub(n(b)) as unknown as F, times: (a, b) => a.mul(b) as unknown as F,
  mod: (a, b) => mod(a, n(b)) as unknown as F, ramp: (t, from) => clamp(t.sub(n(from)).div(RAMP_S), 0, 1) as unknown as F,
};

export interface CrosswalkMaterials {
  readonly frame: MeshStandardNodeMaterial;
  readonly light: MeshStandardNodeMaterial;
  /** x: clock, y: night, z: wetness, the last two from 0 to 1. Written in place, because a uniform of one number makes an object each time. */
  readonly air: Vector3;
  /** The uniform that the shaders read. */
  readonly airNode: unknown;
  dispose(): void;
}

export function createMaterials(): CrosswalkMaterials {
  const air = new Vector3(), airNode = uniform(air).setName('crosswalkAir'), { x: clock, y: night, z: wet } = airNode as unknown as { x: F; y: F; z: F };
  // glowOf() and spillOf() again. smoothstep is the same curve as rise().
  const dusk = smoothstep(NIGHT_FROM, NIGHT_FULL, night), rain = smoothstep(WET_FROM, WET_FULL, wet);
  const glow = dusk.mul(NIGHT_GAIN).add(rain.mul(WET_GAIN)).add(DAY_GLOW) as unknown as F, spill = dusk.mul(NIGHT_SPILL).add(rain.mul(WET_SPILL)) as unknown as F;
  const colour = (hex: number): V3 => { const c = new Color(hex); return vec3(c.r, c.g, c.b) as unknown as V3; };

  const frame = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.frame', polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const finish = attribute('aFinish', 'vec2') as unknown as V2, tint = attribute('color', 'vec3') as unknown as V3;
  frame.colorNode = tint.mul(float(1).sub(wet.mul(0.2))) as never;
  frame.roughnessNode = finish.x.mul(float(1).sub(wet.mul(0.45))) as never;
  frame.metalnessNode = finish.y as never;
  // The reflectors throw back some of the light around them.
  frame.emissiveNode = tint.mul(step(finish.y, float(0.5))).mul(spill) as never;

  const light = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.light', metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const t = attribute('aTiming', 'vec4') as unknown as V4, size = attribute('aSize', 'vec2') as unknown as V2, at = uv() as unknown as V2;
  const now = levels(NODES, clock, { cycle: t.x as unknown as F, shift: t.y as unknown as F, blinkAt: t.z as unknown as F, stopAt: t.w as unknown as F });
  // One value for the whole strip, so the vertex shader works it out.
  const lamp = varying(vec2(now.green as never, now.red as never)) as unknown as V2, lens = float(1).sub(step(1, at.y)) as unknown as F;
  const bars = varying(size) as unknown as V2, cell = at.x.mul(bars.y) as unknown as F, along = fract(cell).sub(0.5).abs() as unknown as F, blur = max(fwidth(cell), 0.004) as unknown as F;
  // A bar fills 90 % of its cell. Far away the gaps melt into it without flicker.
  const bar = float(1).sub(smoothstep(float(0.45).sub(blur), float(0.45).add(blur), along)).mul(smoothstep(0, 0.1, at.y)).mul(float(1).sub(smoothstep(0.9, 1, at.y))) as unknown as F;
  // Three rows of diodes behind the lens, 32 mm apart.
  const grid = vec2(at.x.mul(floor(bars.x.div(0.032))) as never, at.y.mul(3) as never) as unknown as V2, spot = fract(grid).sub(0.5).length() as unknown as F;
  const diode = mix(float(1).sub(smoothstep(0.16, 0.46, spot)).mul(1.25).add(0.45), float(0.95), smoothstep(0.25, 0.9, max(fwidth(grid.x), fwidth(grid.y)))) as unknown as F;
  const shine = colour(GREEN).mul(lamp.x).add(colour(RED).mul(lamp.y)) as unknown as V3, lit = lamp.x.add(lamp.y) as unknown as F;
  const back = at.y.sub(1).clamp(0, 1) as unknown as F, ends = smoothstep(0, 0.14, at.x).mul(float(1).sub(smoothstep(0.86, 1, at.x))) as unknown as F;
  const wash = float(1).sub(back).pow(2).mul(ends).mul(lit).mul(spill) as unknown as F;
  light.colorNode = vec3(0.012, 0.014, 0.016).mul(lens) as never;
  light.roughnessNode = mix(float(1), mix(float(0.3), float(0.12), wet), lens) as never;
  light.emissiveNode = shine.mul(glow).mul(mix(float(0.9), bar.mul(diode), lens)) as never;
  light.opacityNode = mix(wash, float(1), lens) as never;
  return { frame, light, air, airNode, dispose() { frame.dispose(); light.dispose(); } };
}
