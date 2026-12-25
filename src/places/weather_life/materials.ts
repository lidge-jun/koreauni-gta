/**
 * Shaders of 'weather_life'. Outlines, ripples and leaf shapes are computed in the shader, so the module owns no texture.
 */
import { Color, DoubleSide, MeshStandardNodeMaterial } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { abs, atan, attribute, cameraViewMatrix, clamp, dot, exp, float, floor, fract, length, max, mix, mx_noise_float, normalView, normalize, positionViewDirection, positionWorld, sin, smoothstep, step, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { clamp01, rainStrength } from './sites.ts';
import type { WeatherReading } from './sites.ts';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** Kinds of drifting particles, as the shader reads them. */
export const PETAL = 0, GINKGO = 1, MIST = 2;

export interface WeatherLifeMaterials {
  readonly puddle: MeshStandardNodeMaterial;
  readonly drift: MeshStandardNodeMaterial;
  readonly stand: MeshStandardNodeMaterial;
  readonly umbrella: MeshStandardNodeMaterial;
  /** 0..1 water in the puddles */ readonly level: { value: number };
  /** 0..1 falling rain, drives the rings */ readonly rain: { value: number };
  /** colour that the water returns from the sky, linear */ readonly sky: { value: Color };
  update(env: WeatherReading & { readonly night: number; readonly sunDirection: { readonly y: number } }, level: number, timeS: number): void;
  dispose(): void;
}

/** Two numbers in [0, 1) from a cell of the ripple grid. */
const cellHash = (c: V2, k: F): V2 => {
  const a = fract(sin(dot(vec3(c, k), vec3(127.1, 311.7, 74.7))).mul(43758.5453));
  const b = fract(sin(dot(vec3(c, k), vec3(269.5, 183.3, 246.1))).mul(24634.6345));
  return vec2(a, b) as unknown as V2;
};

/** One layer of rings from falling drops: slope of the water along x and z. Every cell gets a new drop at a new place about once a second. */
const rings = (at: V2, time: F, size: number, rate: number, shift: number): V2 => {
  const p = at.mul(1 / size).add(shift), cell = floor(p) as unknown as V2;
  const clock = time.mul(rate).add(cellHash(cell, float(shift) as unknown as F).x), age = fract(clock);
  const drop = cellHash(cell, floor(clock) as unknown as F).mul(0.4).add(0.3);
  const d = fract(p).sub(drop), r = max(length(d), 0.001), front = r.sub(age.mul(0.42));
  const wave = sin(front.mul(46)).mul(exp(abs(front).mul(-16))).mul(age.oneMinus()).mul(smoothstep(0.5, 0.3, r));
  return d.div(r).mul(wave) as unknown as V2;
};

function createPuddle(time: F, level: F, rain: F, sky: V3): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial();
  m.name = 'weather_life.puddle';
  m.transparent = true;
  m.depthWrite = false;
  // Lies 3.5 cm above the paving; the offset keeps far puddles from flickering against it.
  m.polygonOffset = true;
  m.polygonOffsetFactor = -1;
  m.polygonOffsetUnits = -1;

  /** x: seed, y: fade by distance */
  const own = attribute('aPuddle', 'vec2') as unknown as V2;
  const q = uv().sub(0.5).mul(2) as unknown as V2, r = length(q);
  const bays = mx_noise_float(vec3(q.mul(1.7), own.x.mul(37))).mul(0.34).add(mx_noise_float(vec3(q.mul(4.1), own.x.mul(91))).mul(0.1));
  // Water stands deepest in the middle. A falling level uncovers the rim first, so a drying puddle shrinks. The root keeps a share of
  // the area close to the share of the water until it is nearly gone.
  const depth = r.oneMinus().add(bays), shore = mix(float(1.3), float(0.2), level.sqrt());
  const film = smoothstep(shore, shore.add(0.12), depth).mul(smoothstep(1, 0.86, r));

  const at = positionWorld.xz as unknown as V2;
  const slope = rings(at, time, 0.42, 1.15, 0).add(rings(at, time, 0.27, 1.6, 5.3).mul(0.7)).mul(rain);
  const normal = normalize(normalView.add(cameraViewMatrix.mul(vec4(slope.x, 0, slope.y, 0)).xyz.mul(0.22)));
  const facing = clamp(dot(normal, positionViewDirection), 0, 1), mirror = facing.oneMinus().pow(5).mul(0.95).add(0.05);

  m.colorNode = vec3(0.018, 0.021, 0.024) as never;
  m.roughnessNode = float(0.05) as never;
  m.metalnessNode = float(0) as never;
  m.normalNode = normal as never;
  // The environment light already mirrors the sky. This share keeps the water readable where that light is weak.
  m.emissiveNode = sky.mul(mirror.mul(0.4).add(length(slope).mul(0.09))) as never;
  m.opacityNode = film.mul(own.y).mul(mix(float(0.5), float(0.94), mirror)) as never;
  return m;
}

function createDrift(day: F): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial();
  m.name = 'weather_life.drift';
  m.transparent = true;
  m.depthWrite = false;
  m.side = DoubleSide;
  m.metalness = 0;
  m.roughness = 0.85;

  /** rgb and opacity */
  const tint = attribute('aTint', 'vec4') as unknown as V4, kind = attribute('aKind', 'float') as unknown as F;
  const p = uv().sub(0.5).mul(2) as unknown as V2, r = length(p);
  // Cherry petal: a narrow foot below, a broad notched edge above.
  const width = mix(float(0.24), float(0.72), smoothstep(-0.95, 0.35, p.y)), notch = smoothstep(0.24, 0, abs(p.x)).mul(0.26);
  const petal = smoothstep(1, 0.86, length(vec2(p.x.div(width), p.y.add(notch.mul(step(0, p.y))).div(0.92))));
  // Ginkgo leaf: a fan over a thin stalk, split in the middle.
  const f = p.add(vec2(0, 0.45)), reach = length(f), turn = abs(atan(f.x, f.y));
  const fan = smoothstep(1.3, 1.22, reach.add(smoothstep(0.16, 0, turn).mul(0.3))).mul(smoothstep(1.08, 0.98, turn));
  const stalk = smoothstep(0.05, 0.02, abs(p.x)).mul(step(p.y, -0.4)).mul(step(-0.96, p.y));
  const ginkgo = max(fan, stalk);
  const mist = exp(r.mul(r).mul(-3.2)).mul(smoothstep(1, 0.35, r));

  const shape = mix(mix(petal, ginkgo, step(0.5, kind)), mist, step(1.5, kind));
  m.colorNode = tint.rgb as never;
  // Thin leaves let daylight through, so they do not turn black against the sky.
  m.emissiveNode = tint.rgb.mul(day).mul(step(kind, 1.5)).mul(0.32) as never;
  m.opacityNode = shape.mul(tint.a) as never;
  return m;
}

function createSolid(name: string, roughness: number, metalness: number): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial();
  m.name = 'weather_life.' + name;
  m.vertexColors = true;
  m.roughness = roughness;
  m.metalness = metalness;
  return m;
}

/** Sky colour over the puddles, linear: grey under rain clouds, warm at a low sun, nearly black at night. */
export function skyTint(night: number, sunY: number, overcast: number, out: Color): Color {
  const day = 1 - clamp01(night), low = clamp01(1 - Math.abs(sunY) / 0.25) * day * (1 - overcast);
  const mixTo = (clear: number, grey: number, warm: number, dark: number): number => {
    const c = clear + (grey - clear) * overcast;
    return (c + (warm - c) * low * 0.7) * day + dark * (1 - day);
  };
  return out.setRGB(mixTo(0.3, 0.42, 0.78, 0.02), mixTo(0.48, 0.47, 0.46, 0.026), mixTo(0.76, 0.53, 0.3, 0.045));
}

export function createWeatherLifeMaterials(): WeatherLifeMaterials {
  const time = uniform(0), day = uniform(1), level = uniform(0), rain = uniform(0), sky = uniform(new Color(0.42, 0.47, 0.53));
  const puddle = createPuddle(time as unknown as F, level as unknown as F, rain as unknown as F, sky as unknown as V3);
  const drift = createDrift(day as unknown as F), stand = createSolid('stand', 0.42, 0.55), umbrella = createSolid('umbrella', 0.55, 0);
  umbrella.side = DoubleSide;
  return {
    puddle, drift, stand, umbrella, level, rain, sky: sky as unknown as { value: Color },
    update(env, water, timeS) {
      time.value = timeS;
      day.value = 1 - 0.9 * clamp01(env.night);
      level.value = water;
      rain.value = rainStrength(env);
      const overcast = env.weather === 'clear' ? 0 : env.weather === 'cloudy' ? 0.6 : 1;
      skyTint(env.night, env.sunDirection.y, overcast, sky.value as Color);
    },
    dispose() {
      for (const m of [puddle, drift, stand, umbrella]) m.dispose();
    },
  };
}
