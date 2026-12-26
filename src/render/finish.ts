import type { Node, TextureNode } from 'three/webgpu';
import { exp2, float, Fn, If, int, ivec2, Loop, max, min, screenCoordinate, uv, vec3, vec4 } from 'three/tsl';

type F = Node<'float'>; type V2 = Node<'vec2'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
/** A thing of three.js that draws something before others read it, once per frame. */
interface Early { updateBefore(frame: unknown): unknown }
/** Lets an effect rest while nothing of it can be seen. idle() is asked in every frame, right before the effect would work. */
export function resting<N extends object>(node: N, idle: () => boolean): N { const n = node as unknown as Early, own = n.updateBefore.bind(n); n.updateBefore = (frame) => (idle() ? undefined : own(frame)); return node; }

/** Shortest way in pixels that makes a difference. Graphics cards tell places in a picture apart to a 256th of a pixel. */
const STILL = 1 / 512, TAPS = 10;
/**
 * Motion blur of three.js over the sum of two pictures: the game and the drops in front of it. The sum had a picture of its own before, as large
 * as the canvas. A pixel that did not move would be read ten times at the same place, once is enough. Rain that is not there is not read at all.
 */
export const movingSum = (picture: TextureNode, drops: TextureNode, /** more than 0.5 while there are any */ wet: F, way: V2, size: V2): V4 => Fn(() => {
  const here = uv() as unknown as V2, v = way.toConst(), sum = vec4(0).toVar(), read = (t: TextureNode, at: V2): V4 => (t.sample(at as never) as unknown as { level(n: number): V4 }).level(0);
  If(v.mul(size).abs().lessThan(STILL).all(), () => { sum.assign(read(picture, here) as never); If(wet.greaterThan(0.5), () => { sum.addAssign(vec4(read(drops, here).rgb, 0) as never); }); }).Else(() => {
    const at = (i: unknown): V2 => here.add(v.mul(float(i as never).sub((TAPS - 1) / 2).div(TAPS - 1))) as unknown as V2; Loop({ start: int(0), end: int(TAPS), type: 'int', condition: '<' }, ({ i }) => { sum.addAssign(read(picture, at(i)) as never); });
    If(wet.greaterThan(0.5), () => { Loop({ start: int(0), end: int(TAPS), type: 'int', condition: '<' }, ({ i }) => { sum.addAssign(vec4(read(drops, at(i)).rgb, 0) as never); }); }); sum.divAssign(TAPS);
  }); return sum;
})() as unknown as V4;

/** Robust contrast-adaptive sharpening of AMD FidelityFX FSR 1, as in SharpenNode of three.js. That one draws into a picture of its own, this one is part of whatever reads it. */
export const crisp = (picture: TextureNode, sharpness: number): V4 => Fn(() => {
  const p = ivec2(screenCoordinate.xy as never).toConst(), at = (x: number, y: number): V3 => (picture as unknown as { load(at: unknown): V4 }).load(p.add(ivec2(x, y) as never)).rgb.toConst() as unknown as V3, e = at(0, 0), b = at(0, -1), d = at(-1, 0), f = at(1, 0), h = at(0, 1);
  // Around a pixel all black or all white this would be 0 / 0, and what a graphics card makes of that is its own affair.
  const low = min(min(b, d), min(f, h)).toConst() as unknown as V3, high = max(max(b, d), max(f, h)).toConst() as unknown as V3, below = min(low, e).div(high.mul(4).max(1e-5)), above = vec3(1).sub(max(high, e)).div(low.mul(4).sub(4).min(-1e-5)), most = max(below.negate(), above).toConst() as unknown as V3;
  const lobe = max(float(-(0.25 - 1 / 16)), min(max(most.r, max(most.g, most.b)), float(0))).mul(exp2(float(-sharpness))).toConst(); return vec4(b.add(d).add(f).add(h).mul(lobe).add(e).div(lobe.mul(4).add(1)), 1);
})() as unknown as V4;
