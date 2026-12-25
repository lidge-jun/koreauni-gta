import { ClampToEdgeWrapping, Data3DTexture, DataTexture, FloatType, HalfFloatType, LinearFilter, RedFormat, RGBAFormat, UnsignedByteType } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { clamp, cos, dot, float, Fn, max, mix, positionWorld, sin, smoothstep, texture, texture3D, varying, vec2, vec3, vec4 } from 'three/tsl';
import { Vector3 } from 'three/webgpu';
import { refreshSoon } from './materials/still.ts';
import { uniform } from './uniforms.ts';

type F = Node<'float'>; type V3 = Node<'vec3'>;
/** How much sky each place sees: 4 m cells over the whole map, stored as a first-order spherical function. Built by bake/openness.ts. */
export const OPEN_LEVELS = [0.4, 3, 7, 13, 22, 36] as const;
const blank3 = (): Data3DTexture => { const t = new Data3DTexture(new Uint8Array([255, 128, 192, 128]), 1, 1, 1); t.format = RGBAFormat; t.type = UnsignedByteType; t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true; return t; };
const openTex = texture3D(blank3()), groundTex = texture(new DataTexture(new Float32Array([0]), 1, 1, RedFormat, FloatType));
const area = { min: uniform(new Vector3()), size: uniform(new Vector3(1, 1, 1)), levels: uniform(OPEN_LEVELS.length) };

/** Height above the terrain. Read in the vertex stage, so the terrain picture costs the pixel shader no sampler. */
const above = varying(positionWorld.y.sub(groundTex.sample(positionWorld.xz.sub(area.min.xz).div(area.size.xz)).level(0 as never).r), 'vAboveGround') as unknown as F;
const level = Fn(([h]: [F]) => {
  let r = float(0.5) as unknown as F; const l = OPEN_LEVELS;
  for (let i = 1; i < l.length; i++) r = r.add(clamp(h.sub(l[i - 1]).div(l[i] - l[i - 1]), 0, 1)) as unknown as F;
  return r.div(area.levels);
}) as unknown as (h: F) => F;
/** xyz: direction the sky opens towards, w: share of the whole sphere that is sky, 0..0.5. */
export const openness = Fn(() => {
  const p = positionWorld.xz.sub(area.min.xz).div(area.size.xz), t = openTex.sample(vec3(p.x, p.y, level(above))).level(0 as never);
  return vec4(t.yzw.sub(128 / 255).mul(255 / 127).mul(0.75), t.x.mul(0.5));
})().toVar('openness') as unknown as Node<'vec4'>;
/** Sky share seen by a flat surface facing n (blur 1) or by a mirror looking along n (blur 0). */
export const skyShare = (n: V3, blur: F): F => clamp(openness.w.add(dot(openness.xyz as unknown as V3, n).mul(mix(float(1), float(2 / 3), blur))), 0, 1) as unknown as F;

export function setOpenness(cells: Uint8Array, nx: number, nz: number, x0: number, z0: number, step: number, ground: Float32Array, gx: number, gz: number): void {
  const t = new Data3DTexture(cells, nx, nz, OPEN_LEVELS.length); t.format = RGBAFormat; t.type = UnsignedByteType; t.minFilter = t.magFilter = LinearFilter; t.wrapS = t.wrapT = t.wrapR = ClampToEdgeWrapping; t.unpackAlignment = 1; t.needsUpdate = true; t.name = 'openness';
  openTex.value = t; area.min.value.set(x0 - step / 2, 0, z0 - step / 2); area.size.value.set(nx * step, 1, nz * step);
  const g = new DataTexture(ground as Float32Array<ArrayBuffer>, gx, gz, RedFormat, FloatType); g.minFilter = g.magFilter = LinearFilter; g.needsUpdate = true; g.name = 'terrain height'; groundTex.value = g;
}

/**
 * Probes around the baked streets. Six blocks lie side by side along x: lamp light in red, green and blue, then open sky,
 * sun bounce by day and sun bounce at dusk. Heights are measured from the terrain because the streets slope.
 */
const probeTex = texture3D((() => { const t = new Data3DTexture(new Uint16Array(4), 1, 1, 1); t.format = RGBAFormat; t.type = HalfFloatType; t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true; return t; })());
export const PROBE_LEVELS = [0.5, 1.8, 3.4, 5.6, 8.6, 13] as const;
const box = { min: uniform(new Vector3(1e6, 0, 0)), step: uniform(2), count: uniform(new Vector3(1, PROBE_LEVELS.length, 1)), /** 0 while one region gives way to another */ share: uniform(1) };
export const setProbeShare = (v: number): void => { box.share.value = v; };
export interface ProbeGrid { min: readonly [number, number, number]; step: number; levels: readonly number[]; count: readonly [number, number, number] }
/** Call while the share is 0 and leave it there for SPREAD frames: until then some meshes still read the old region. */
export function setProbes(t: Data3DTexture, g: ProbeGrid): void {
  if (g.levels.join() !== PROBE_LEVELS.join()) throw new Error('the probe heights differ from src/render/volumes.ts'); probeTex.value = t; refreshSoon(); box.min.value.set(...g.min); box.step.value = g.step; box.count.value.set(...g.count);
}
const cell = positionWorld.xz.sub(box.min.xz).div(box.step).toVar('probeCell') as unknown as Node<'vec2'>;
/** 1 inside the baked box, fading to 0 over its outer cells and above the roofs. */
export const probeWeight = Fn(() => {
  const d = cell.min(box.count.xz.sub(1).sub(cell)); return smoothstep(-0.5, 2.5, d.x).mul(smoothstep(-0.5, 2.5, d.y)).mul(smoothstep(13, 19, above).oneMinus()).mul(box.share);
})().toVar('probeWeight') as unknown as F;
const rung = Fn(([h]: [F]) => { let r = float(0) as unknown as F; const l = PROBE_LEVELS; for (let i = 1; i < l.length; i++) r = r.add(clamp(h.sub(l[i - 1]).div(l[i] - l[i - 1]), 0, 1)) as unknown as F; return r; }) as unknown as (h: F) => F;
/** One quantity from direction n: blur 0 along a mirror ray, 1 as a matt surface facing n gathers it, divided by pi. */
export const probe = (block: number, n: V3, blur: F): F => {
  const c = clamp(cell.add(n.xz.mul(blur).mul(0.3)), vec2(0), box.count.xz.sub(1)), y = rung(above.add(n.y.mul(0.4)) as unknown as F), t = probeTex.sample(vec3(c.x.add(0.5).add(box.count.x.mul(block)).div(box.count.x.mul(6)), y.add(0.5).div(box.count.y), c.y.add(0.5).div(box.count.z))).level(0 as never) as unknown as Node<'vec4'>;
  return max(t.w.add(dot(t.xyz, n).mul(mix(float(1), float(2 / 3), blur))), 0) as unknown as F;
};
