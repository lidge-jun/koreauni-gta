/** Shaders of 'water_craft'. Waves, rings, curtains, foam and spray are computed in the shader, so the module owns no texture. */
import { Color, DoubleSide, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Vector3 } from 'three/webgpu';
import type { Material, Node } from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cameraViewMatrix, cameraWorldMatrix, clamp, cos, dot, exp, float, floor, fract, length, max, mix, mx_noise_float, normalize, positionGeometry,
  positionWorld, pow, reflect, sin, smoothstep, step, uniform, vec2, vec3, vec4, vertexColor,
} from 'three/tsl';
import { CULL_DISTANCE_M, CULL_FADE_M, MODULE_NAME } from './sites.ts';
import type { WaterLight } from './sites.ts';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** How far a site sinks before it disappears, metres. Higher than the tallest wall. */
const SINK_M = 6;

export interface WaterMaterials {
  readonly stone: MeshStandardNodeMaterial;
  readonly surface: MeshStandardNodeMaterial;
  readonly falls: MeshBasicNodeMaterial;
  readonly spray: MeshBasicNodeMaterial;
  /** Values that the shaders read. */
  readonly inputs: { readonly time: { value: number }; readonly night: { value: number }; readonly rain: { value: number } };
  update(light: WaterLight, timeS: number): void;
  dispose(): void;
}
interface Inputs { time: F; night: F; rain: F; zenith: V3; horizon: V3; sun: V3; foam: V3; towards: V3 }

/** 0 near the camera, 1 at the cull distance, on the ground plane. */
const farness = (at: V3): F => smoothstep(CULL_DISTANCE_M - CULL_FADE_M, CULL_DISTANCE_M, length(at.xz.sub(cameraPosition.xz))) as unknown as F;
/** The place itself, or below the ground when it is about to be culled. */
const sunk = (p: V3): V3 => p.sub(vec3(0, farness(p).mul(SINK_M), 0)) as unknown as V3;

/** Two numbers in [0, 1) from a cell of the ripple grid. */
const cellHash = (c: V2, k: F): V2 => {
  const a = fract(sin(dot(vec3(c, k), vec3(127.1, 311.7, 74.7))).mul(43758.5453)), b = fract(sin(dot(vec3(c, k), vec3(269.5, 183.3, 246.1))).mul(24634.6345));
  return vec2(a, b) as unknown as V2;
};
/** Rings from falling drops: slope of the water along x and z. */
const rings = (at: V2, time: F, size: number, rate: number, shift: number): V2 => {
  const p = at.mul(1 / size).add(shift), cell = floor(p) as unknown as V2, clock = time.mul(rate).add(cellHash(cell, float(shift) as unknown as F).x), age = fract(clock);
  const drop = cellHash(cell, floor(clock) as unknown as F).mul(0.4).add(0.3), d = fract(p).sub(drop), r = max(length(d), 0.001), front = r.sub(age.mul(0.42));
  return d.div(r).mul(sin(front.mul(44)).mul(exp(abs(front).mul(-15))).mul(age.oneMinus()).mul(smoothstep(0.5, 0.3, r))) as unknown as V2;
};
/** Directions, wave numbers per metre, speeds and slopes of the small waves. */
const WAVES = [[0.8, 0.6, 1.7, 1.5, 0.034], [-0.55, 0.835, 2.9, 2.1, 0.032], [0.24, -0.97, 4.7, 2.9, 0.028], [-0.93, -0.37, 7.3, 3.8, 0.024], [0.64, -0.77, 12.1, 5.1, 0.019]] as const;

function createSurface(u: Inputs): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial();
  m.name = MODULE_NAME + '.surface';
  m.transparent = true;
  m.depthWrite = false;
  /** x height of the waves, y and z drift, w seed */
  const own = attribute('aWater', 'vec4') as unknown as V4, at = positionWorld.xz as unknown as V2, away = length(cameraPosition.sub(positionWorld));
  const p = at.sub(own.yz.mul(u.time).mul(0.35)) as unknown as V2, bend = mx_noise_float(p.mul(0.45).add(own.w.mul(17)));
  let slope = vec2(0, 0) as unknown as V2;
  for (const [x, z, k, speed, a] of WAVES) slope = slope.add(vec2(x, z).mul(cos(dot(p, vec2(x, z)).mul(k).add(u.time.mul(speed)).add(bend.mul(2.5 + k * 0.25))).mul(a))) as unknown as V2;
  const falling = rings(at, u.time, 0.46, 1.15, 0).add(rings(at, u.time, 0.29, 1.6, 5.3).mul(0.75)).mul(u.rain) as unknown as V2;
  // Rain also roughens the waves. Far away they melt into each other, otherwise the glitter flickers.
  const s = slope.mul(own.x).mul(u.rain.mul(0.7).add(1)).add(falling.mul(0.34)).mul(float(1).div(away.mul(0.022).add(1))) as unknown as V2;
  const normal = normalize(vec3(s.x.negate(), 1, s.y.negate())) as unknown as V3, view = normalize(cameraPosition.sub(positionWorld)) as unknown as V3;
  const mirror = clamp(dot(normal, view), 0, 1).oneMinus().pow(5).mul(0.96).add(0.04) as unknown as F, back = normalize(reflect(view.negate() as never, normal as never)) as unknown as V3;
  const sky = mix(u.horizon, u.zenith, clamp(back.y, 0, 1).pow(0.6)) as unknown as V3, aim = clamp(dot(back, u.towards), 0, 1);
  // Single facets of the waves catch the sun for a moment.
  const facet = smoothstep(0.3, 0.75, mx_noise_float(vec3(at.mul(vec2(19, 23)), u.time.mul(2.2)))), glitter = pow(aim, float(260)).mul(2.6).add(pow(aim, float(36)).mul(facet).mul(0.45));
  // Lamps along the paths draw long, warm streaks at night.
  const streak = smoothstep(0.18, 0.62, mx_noise_float(vec2(at.x.add(at.y).mul(0.5).add(s.x.mul(9)), at.x.sub(at.y).mul(0.13).add(s.y.mul(5))))).mul(u.night);
  // Sunlight on the bottom.
  const net = pow(abs(mx_noise_float(vec3(p.mul(1.5).add(s.mul(3)), u.time.mul(0.35)))).oneMinus(), float(9)).mul(u.night.oneMinus()).mul(u.rain.mul(0.8).oneMinus());
  const body = mix(vec3(0.004, 0.075, 0.085), vec3(0.012, 0.14, 0.135), bend.mul(0.5).add(0.5));
  m.colorNode = body.add(vec3(0.05, 0.11, 0.09).mul(net)) as never;
  m.roughnessNode = float(0.07) as never;
  m.metalnessNode = float(0) as never;
  m.normalNode = normalize(cameraViewMatrix.mul(vec4(normal, 0)).xyz) as never;
  // The environment light mirrors the sky as well. This share keeps the water alive where that light is weak.
  m.emissiveNode = sky.mul(mirror.mul(0.5).add(length(s).mul(0.3))).add(u.sun.mul(glitter)).add(u.sun.mul(streak).mul(mirror.mul(0.8).add(0.1))).add(u.foam.mul(length(falling)).mul(0.14)) as never;
  m.opacityNode = mix(float(0.8), float(0.97), mirror).mul(farness(positionWorld as unknown as V3).oneMinus()) as never;
  m.positionNode = sunk(positionGeometry as unknown as V3) as never;
  return m;
}

function createFalls(u: Inputs): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial();
  m.name = MODULE_NAME + '.falls';
  m.transparent = true;
  m.depthWrite = false;
  m.side = DoubleSide;
  /** x metres along the lip, y seconds since the lip, z way down or way out, w strength */
  const flow = attribute('aFlow', 'vec4') as unknown as V4, edge = attribute('aEdge', 'vec2') as unknown as V2, x = flow.x, way = flow.z;
  // Seen along with the falling water nothing changes, so the pattern depends on the moment a drop left the lip. That stretches it as it speeds up.
  const left = u.time.sub(flow.y);
  const broad = mx_noise_float(vec2(x.mul(1.9), left.mul(1.3))), strands = mx_noise_float(vec2(x.mul(8), left.mul(3.1).add(x.mul(0.7)))), fine = mx_noise_float(vec2(x.mul(25), left.mul(8.5)));
  const water = smoothstep(-0.55, 0.5, broad.mul(0.65).add(strands.mul(0.62)).add(fine.mul(0.3)).sub(way.mul(0.12))), white = clamp(smoothstep(-0.05, 0.62, strands.mul(0.7).add(fine.mul(0.5)).add(way.mul(0.42))).add(smoothstep(0.86, 1, way).mul(0.5)), 0, 1);
  // Foam: bubbles that drift away from the foot and dissolve.
  const out = u.time.mul(0.55), bubbles = mx_noise_float(vec2(x.mul(4.2), way.mul(2.6).sub(out))).add(mx_noise_float(vec2(x.mul(11), way.mul(7).sub(out.mul(2.2)))).mul(0.6));
  const foam = smoothstep(-0.35, 0.55, bubbles.add(way.oneMinus().mul(0.7)).sub(0.25)).mul(way.oneMinus().pow(1.15)), apron = step(0.5, edge.y);
  const clear = mix(u.zenith, u.horizon, 0.55).mul(vec3(0.5, 0.78, 0.78)).add(u.foam.mul(vec3(0.05, 0.14, 0.14)));
  m.colorNode = mix(clear, u.foam.mul(fine.mul(0.16).add(1)), max(white, apron)) as never;
  m.opacityNode = mix(mix(float(0.2), float(0.93), water).mul(white.mul(0.35).add(0.65)), foam.mul(0.86), apron).mul(edge.x).mul(flow.w).mul(farness(positionWorld as unknown as V3).oneMinus()) as never;
  m.positionNode = sunk(positionGeometry as unknown as V3) as never;
  return m;
}

function createSpray(u: Inputs): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial();
  m.name = MODULE_NAME + '.spray';
  m.transparent = true;
  m.depthWrite = false;
  m.side = DoubleSide;
  /** x seed, y half size, z how high it gets, w kind */
  const corner = attribute('aCorner', 'vec2') as unknown as V2, own = attribute('aSpray', 'vec4') as unknown as V4, strength = attribute('aAlpha', 'float') as unknown as F, seed = own.x, drop = step(0.5, own.w);
  // Mist lives for about three seconds, a drop as long as it flies.
  const flight = own.z.mul(8 / 9.81).sqrt(), clock = u.time.div(mix(seed.mul(1.4).add(2.6), flight, drop)).add(seed.mul(7)), turn = floor(clock), age = fract(clock), dice = cellHash(vec2(seed.mul(97), turn) as unknown as V2, seed);
  const angle = dice.x.mul(6.2832), side = vec2(sin(angle), cos(angle));
  const up = mix(own.z.mul(age).mul(0.75), own.z.mul(4).mul(age).mul(age.oneMinus()).mul(dice.y.mul(0.6).add(0.4)), drop), aside = side.mul(age).mul(mix(own.y.mul(0.7), dice.y.mul(0.3).add(0.08), drop));
  const size = own.y.mul(mix(age.mul(0.7).add(0.7), float(1), drop)), right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz, top = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
  const centre = positionGeometry.add(vec3(aside.x, up, aside.y)), stretch = mix(float(0.62), float(1.5), drop);
  m.positionNode = sunk(centre.add(right.mul(corner.x.mul(size))).add(top.mul(corner.y.mul(size).mul(stretch))) as unknown as V3) as never;
  const r = length(corner), torn = mx_noise_float(corner.mul(1.4).add(vec2(seed.mul(31), u.time.mul(0.25).add(seed.mul(53))))).mul(0.4);
  const cloud = smoothstep(0.95, 0.05, r.add(torn)).mul(smoothstep(1, 0.65, r)).mul(smoothstep(0, 0.2, age)).mul(smoothstep(1, 0.45, age)), bead = smoothstep(1, 0.45, r);
  m.colorNode = u.foam.mul(mix(float(0.95), float(1.12), drop)) as never;
  m.opacityNode = mix(cloud, bead, drop).mul(strength).mul(farness(positionWorld as unknown as V3).oneMinus()) as never;
  return m;
}

function createStone(u: Inputs): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial();
  m.name = MODULE_NAME + '.stone';
  m.side = DoubleSide;
  m.metalness = 0;
  /** x roughness, y sway in the wind, z seed, w wetness */
  const own = attribute('aStone', 'vec4') as unknown as V4, p = positionWorld as unknown as V3, grain = mx_noise_float(p.mul(14)).mul(0.13).add(mx_noise_float(p.mul(2.3)).mul(0.17)), wet = max(own.w, u.rain.mul(0.8)), still = step(0.01, own.y).oneMinus();
  m.colorNode = vec3(vertexColor() as never).mul(grain.mul(still).add(1)).mul(mix(float(1), float(0.62), wet.mul(still))) as never;
  m.roughnessNode = clamp(own.x.mul(mix(float(1), float(0.45), wet)).add(grain.mul(0.25)), 0.08, 1) as never;
  const blow = u.time.mul(1.25).add(own.z), sway = vec3(sin(blow).add(sin(blow.mul(2.3)).mul(0.4)), 0, cos(blow.mul(0.83))).mul(own.y.mul(0.045).mul(u.rain.mul(0.8).add(1)));
  m.positionNode = sunk(positionGeometry.add(sway) as unknown as V3) as never;
  return m;
}

export function createWaterMaterials(): WaterMaterials {
  const time = uniform(0), night = uniform(0), rain = uniform(0), towards = uniform(new Vector3(0, 1, 0)), tint = (): Node<'vec3'> & { value: Color } => uniform(new Color(0, 0, 0)) as unknown as Node<'vec3'> & { value: Color };
  const zenith = tint(), horizon = tint(), sun = tint(), foam = tint();
  const u = { time, night, rain, zenith, horizon, sun, foam, towards } as unknown as Inputs;
  const stone = createStone(u), surface = createSurface(u), falls = createFalls(u), spray = createSpray(u), all: readonly Material[] = [stone, surface, falls, spray];
  return {
    stone, surface, falls, spray, inputs: { time, night, rain },
    update(light, timeS) {
      time.value = timeS;
      night.value = light.night;
      rain.value = light.rain;
      zenith.value.setRGB(...light.zenith);
      horizon.value.setRGB(...light.horizon);
      sun.value.setRGB(...light.sun);
      foam.value.setRGB(...light.foam);
      towards.value.set(...light.towards);
    },
    dispose() { for (const m of all) m.dispose(); },
  };
}
