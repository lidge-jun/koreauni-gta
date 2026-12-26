import { DepthTexture, DataTexture, Matrix4 } from 'three/webgpu';
import type { Node, PerspectiveCamera, Texture, TextureNode } from 'three/webgpu';
import { cameraFar, cameraNear, cameraProjectionMatrix, cameraProjectionMatrixInverse, cameraWorldMatrix, float, Fn, getScreenPositionAndDepth, getViewPosition, If, interleavedGradientNoise, mix, positionView, screenCoordinate, smoothstep, texture, vec3, vec4 } from 'three/tsl';
import { traceLinear } from 'three/addons/tsl/utils/traceLinear.js';
import { refreshAll } from './materials/still.ts';
import { U, uniform } from './uniforms.ts';

type F = Node<'float'>; type V2 = Node<'vec2'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
/** What the pipeline lets see-through materials read: this frame's depth and the finished picture of the frame before. */
const noDepth = new DepthTexture(1, 1), noColour = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1), depth = texture(noDepth), colour = texture(noColour), on = uniform(0), before = uniform(new Matrix4()), next = new Matrix4(), /** shifts the sampling pattern each frame, so the temporal pass can average it */ phase = uniform(0);
export function setScreen(d: Texture | null, c: Texture | null): void { /* without the mirror nothing may hold on to pictures of a pipeline that is gone */ depth.value = (d && c ? d : noDepth) as never; colour.value = d && c ? c : noColour; const v = d && c ? 1 : 0; if (on.value !== v) { on.value = v; refreshAll(); } }
/** Call once per drawn frame, before drawing. A window without a size has no shape either, and what the camera makes of that is no number: the last good view stays. */
export function trackCamera(camera: PerspectiveCamera): void { phase.value = (phase.value + 1) % 32; camera.updateMatrixWorld(); if (!Number.isFinite(camera.projectionMatrix.determinant())) return; before.value.copy(next); next.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); }

const STEPS = 14, LENGTH = 26;
/** Mirror image on clear glass: marches this pixel's reflected ray through the depth picture. normal and result in view and linear space; alpha is 1 where the ray met something. */
export const glassMirror = Fn(([n]: [V3]) => {
  const out = vec4(0).toVar();
  If((on as unknown as F).greaterThan(0.5), () => {
    const p = positionView.add(n.mul(0.03)), dir = positionView.normalize().reflect(n), length = dir.z.greaterThan(0.001).select(float(cameraNear).negate().sub(p.z).div(dir.z.max(0.001)).mul(0.96).min(LENGTH), float(LENGTH)).max(0), a = getScreenPositionAndDepth(p as never, cameraProjectionMatrix as never) as unknown as V3, b = getScreenPositionAndDepth(p.add(dir.mul(length)) as never, cameraProjectionMatrix as never) as unknown as V3, jitter = interleavedGradientNoise(screenCoordinate.add((phase as unknown as F).mul(5.588238)) as never);
    const inverse = cameraProjectionMatrixInverse, rayZ = (s: F): F => (getViewPosition(mix(a.xy, b.xy, s) as never, mix(a.z, b.z, s) as never, inverse as never) as unknown as V3).z as unknown as F;
    const behind = (at: V2, s: F, raw: F): F => (getViewPosition(at as never, raw as never, inverse as never) as unknown as V3).z.sub(rayZ(s)) as unknown as F, limit = (s: F): F => rayZ(s).negate().mul(0.06).add(0.5) as unknown as F;
    const r = traceLinear(depth as never, a as never, b as never, { steps: STEPS, refine: true, parameter: (i: F) => { const s = i.add(jitter.mul(0.6)).add(0.4).div(STEPS); return s.mul(s.mul(0.6).add(0.4)); }, near: cameraNear, far: cameraFar, acceptHit: (at: V2, s: F, raw: F) => behind(at, s, raw).lessThan(limit(s)).and(raw.lessThan(0.99999)) } as never) as unknown as { hit: Node<'bool'>; uv: V2; depth: F; parameter: F };
    If(r.hit, () => {
      const world = cameraWorldMatrix.mul(vec4(getViewPosition(r.uv as never, r.depth as never, inverse as never) as unknown as V3, 1)), was = before.mul(world) as unknown as V4, at = was.xy.div(was.w).mul(vec3(0.5, -0.5, 0).xy).add(0.5), edge = smoothstep(0, 0.09, at.x).mul(smoothstep(1, 0.91, at.x)).mul(smoothstep(0, 0.09, at.y)).mul(smoothstep(1, 0.91, at.y));
      out.assign(vec4((colour.sample(at as never).level(0 as never) as unknown as V4).rgb.min(8), edge.mul(/* a doubtful hit fades out instead of flickering */ smoothstep(1, 0.4, behind(r.uv, r.parameter, r.depth).div(limit(r.parameter))))) as never);
    });
  });
  return out;
}) as unknown as (n: V3) => V4;
