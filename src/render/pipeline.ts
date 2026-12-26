import { AgXToneMapping, Matrix4, NearestFilter, RedFormat, RendererUtils, RenderPipeline, RGBAFormat, RGFormat, SRGBColorSpace, UnsignedByteType, Vector2 } from 'three/webgpu';
import type { DirectionalLight, Node, PassNode, PerspectiveCamera, Scene, TextureNode, WebGPURenderer } from 'three/webgpu';
import { builtinAOContext, builtinIndirectDiffuseContext, builtinIndirectSpecularContext, builtinShadowContext, cameraProjectionMatrixInverse, clearcoat, clearcoatRoughness, depthToViewZ, float, Fn, getViewPosition, If, interleavedGradientNoise, luminance, metalness, mix, mrt, normalView, packNormalToOctahedral, pass, positionView, positionViewDirection, reference, renderOutput, roughness, rtt, sample, saturation, screenCoordinate, screenUV, smoothstep, uniform, unpackOctahedralToNormal, uv, vec2, vec3, vec4, velocity, velocityViewZ } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bilateralBlur } from 'three/addons/tsl/display/BilateralBlurNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { depthAwareBlend } from 'three/addons/tsl/display/depthAwareBlend.js';
import { depthAwareBlur } from 'three/addons/tsl/display/depthAwareBlur.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { recurrentDenoise } from 'three/addons/tsl/display/RecurrentDenoiseNode.js';
import { reprojectedBeauty } from 'three/addons/tsl/display/ReprojectedBeautyNode.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { temporalReproject } from 'three/addons/tsl/display/TemporalReprojectNode.js';
import { sss } from 'three/addons/tsl/display/SSSNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { crisp, movingSum, resting } from './finish.ts';
import { freesNormals, picturesOf } from './freed.ts';
import { halfPrepass, shareRays, spread } from './half.ts';
import type { Surfaces } from './half.ts';
import type { Halo } from './halo.ts';
import type { Effects } from './quality.ts';
import { sized, visiting } from './scale.ts';
import { steady } from './steady.ts';
import { setScreen } from './screen.ts';
import { U } from './uniforms.ts';
import { Upscaler } from './upscale.ts';
import type { Rain } from './weather.ts';

type F = Node<'float'>; type V2 = Node<'vec2'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
/** One pass of a five-tap blur that stops at depth edges, for two values at once. */
const soft = (depth: TextureNode, camera: PerspectiveCamera, step: V2, read: (at: V2) => V2): V4 => Fn(() => {
  const near = reference('near', 'float', camera), far = reference('far', 'float', camera), z = (at: V2): F => depthToViewZ((depth.sample(at as never) as unknown as V4).r as never, near as never, far as never, camera as never) as unknown as F, here = uv() as unknown as V2, z0 = z(here).toVar(), sum = vec3(0).toVar();
  for (const i of [-2, -1, 0, 1, 2]) { const at = here.add(step.mul(i)) as unknown as V2, w = z(at).sub(z0).abs().mul(-4).exp().mul(Math.exp(-0.5 * i * i / 1.6)); sum.addAssign(vec3(read(at), 1).mul(w)); }
  return vec4(sum.xy.div(sum.z), 0, 1);
})() as unknown as V4;
/** Share of the sun in the haze below which shafts of light are left out. */
const FAINT = 0.02;
/** Size of the picture of the rain while it is dry, as a share of the canvas. */
const SPECK = 1 / 64;
/** Pixels of the canvas each way below which nothing is drawn. A window that is minimised has none at all, and the effects would divide by that. */
const VISIBLE = 8;
/** Pixels each way that the bloom begins with at least: it halves them four times. */
const HALVED = 16;
/** What three.js notes down in the renderer while it draws. */
const NOTES = ['contextNode', 'lighting', '_callDepth', '_currentRenderContext', '_currentRenderObjectFunction', '_handleObjectFunction', '_currentRenderBundle', '_currentSourceMaterial'] as const;
/**
 * three.js puts everything back that it changed for a picture, but only when it gets to the end of it. One error in between, and every later picture
 * had the wrong colours, a camera that is shifted a little, and all shaders made anew because it still believed to be inside of another picture.
 */
function mending(renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, draw: () => void): () => void {
  const r = renderer as unknown as Record<(typeof NOTES)[number], unknown> & { lighting: { _cache: unknown[] }; _nodes: { nodeFrame: { renderId: number } } }, notes: unknown[] = NOTES.map(() => null), state = {}, shape = new Matrix4(), inverse = new Matrix4();
  return () => {
    RendererUtils.saveRendererState(renderer, state as never); for (let i = 0; i < NOTES.length; i++) notes[i] = r[NOTES[i]!]; shape.copy(camera.projectionMatrix); inverse.copy(camera.projectionMatrixInverse);
    const { name, overrideMaterial, background, backgroundNode, matrixWorldAutoUpdate } = scene as Scene & { backgroundNode?: Node | null }, { mask } = camera.layers, lights = r.lighting._cache.length, { nodeFrame } = r._nodes, { renderId } = nodeFrame; let whole = false;
    try { draw(); whole = true; } finally {
      if (!whole) {
        for (let i = 0; i < NOTES.length; i++) (r as Record<string, unknown>)[NOTES[i]!] = notes[i]; r.lighting._cache.length = lights; nodeFrame.renderId = renderId; RendererUtils.restoreRendererState(renderer, state as never);
        Object.assign(scene, { name, overrideMaterial, background, backgroundNode, matrixWorldAutoUpdate }); camera.layers.mask = mask; camera.projectionMatrix.copy(shape); camera.projectionMatrixInverse.copy(inverse);
      }
    }
  };
}
export interface PipelineInputs { renderer: WebGPURenderer; scene: Scene; camera: PerspectiveCamera; rain: Rain; halo: Halo; sun: DirectionalLight; effects: Effects; /** a light with a finished shadow map, for shafts of light */ shaftLight: DirectionalLight | null }
export interface Pipeline { render(): void; /** size of the canvas in pixels, and the share of it that is really drawn. Without a size it rests and keeps what it has. */ resize(w: number, h: number, scale: number): void; /** forgets the frames before, which may have been drawn while parts were missing */ restart(): void; dispose(): void }

/**
 * Order: pre-pass (normal, roughness, velocity) -> ambient occlusion or bounce light -> reflections -> picture -> shafts -> temporal
 * anti-aliasing -> rain and motion blur -> bloom -> tone curve and grading. The addon nodes and their measured cost are in 004_render_lab.md.
 */
export function buildPipeline({ renderer, scene, camera, rain, halo, sun, effects: e, shaftLight }: PipelineInputs): Pipeline {
  const P = new RenderPipeline(renderer), picture = pass(scene, camera, { samples: 0 }) as PassNode, /** pixels of the picture */ size = uniform(new Vector2(1920, 1080)), /** pixels of the canvas */ canvas = uniform(new Vector2(1920, 1080)), owned: { dispose?(): void }[] = [picture]; picture.name = 'Picture';
  // Everything up to the temporal pass works at the size of the picture, which may be smaller than the canvas. Effects of three.js would take the canvas.
  let scale = 1; const inner = (): number => scale, half = (): number => scale * 0.5, scaled: { setResolutionScale(s: number): unknown }[] = [picture], histories: object[] = [], /** a picture made from an expression, share: of the size of the picture, or null for the size of the canvas */ drawn = (node: Node, share: number | null = 1): TextureNode => { const t = rtt(node as never, null, null, { depthBuffer: false } as never); owned.push(t as never); if (share !== null) scaled.push({ setResolutionScale: (z) => t.setResolutionScale(z * share) }); return steady(t) as unknown as TextureNode; };
  const upscale = e.antialias === 'taau', temporal = upscale || e.antialias === 'traa'; 
  let depth: TextureNode, motion: TextureNode | null = null, viewZ: F, context: Node | null = null;
  if (e.prepass) {
    const pre = pass(scene, camera, { samples: 0 }) as PassNode; pre.name = 'Pre'; pre.transparent = false; scaled.push(pre); owned.push(picturesOf(renderer, pre), picturesOf(renderer, picture), pre);
    pre.setMRT(mrt({ output: packNormalToOctahedral(/* single-sheet parts such as mudguards may be wound the wrong way round */ normalView.mul(normalView.dot(positionViewDirection).lessThan(-0.15).select(-1, 1))), metalrough: vec2(metalness, /* reflections follow the clear coat of car paint */ mix(roughness, clearcoatRoughness.max(0.04), clearcoat.mul(0.85))), velocity: vec3(velocity, velocityViewZ) } as never));
    const n = pre.getTexture('output'), m = pre.getTexture('metalrough'); n.format = RGFormat; n.minFilter = n.magFilter = NearestFilter; m.type = UnsignedByteType; m.format = RGFormat; pre.getTexture('velocity').format = RGBAFormat;
    const packed = pre.getTextureNode('output') as TextureNode, mr = pre.getTextureNode('metalrough') as unknown as V4, decode = (v: Node): V3 => unpackOctahedralToNormal((v as V4).rg) as unknown as V3, normal = sample((at: Node) => decode(packed.sample(at as never) as unknown as Node)) as unknown as V3;
    depth = pre.getTextureNode('depth') as TextureNode; motion = pre.getTextureNode('velocity') as TextureNode; viewZ = pre.getViewZNode() as unknown as F; picture.getTextureNode('output');
    const surfaces: Surfaces = { depth, normalAt: (at) => (normal as unknown as { sample(at: V2): V3 }).sample(at), roughnessAt: (at) => ((mr as unknown as TextureNode).sample(at as never) as unknown as V4).g as unknown as F, decode: (t) => decode(t as unknown as Node), camera };
    if (e.occlusion === 'gtao') {
      const a = sized(steady(ao(depth as never, normal as never, camera)), inner); a.resolutionScale = 0.5; a.radius.value = 0.9; a.thickness.value = 0.8; a.samples.value = 12; owned.push(a);
      const px = vec2(float(2).div(size.x), 0), py = vec2(0, float(2).div(size.y)), h = drawn(vec4(vec3(depthAwareBlur(a.getTextureNode() as never, depth as never, px as never, camera, 2, 0.5) as never), 1)), v = drawn(vec4(vec3(depthAwareBlur(h as never, depth as never, py as never, camera, 2, 0.5) as never), 1));
      context = builtinAOContext(v.sample(screenUV).r as never, context as never);
    } else if (e.occlusion === 'ssgi') {
      // Bounced light, for a quarter of the pixels. Its rays reach far across the screen, where a small picture is also much faster to read.
      const h = halfPrepass(pre, half), small = (node: Node): TextureNode => drawn(node, 0.5), facing = sample((at: Node) => decode(h.normal.sample(at as never) as unknown as Node)); steady(h.pass); owned.push(h.pass);
      const g = sized(steady(ssgi(small(reprojectedBeauty(picture, pre) as never) as never, h.depth as never, facing as never, camera)), half); g.sliceCount.value = e.bounceSlices; g.stepCount.value = 10; g.giIntensity.value = 3; g.radius.value = 6; g.thickness.value = 0.6; owned.push(g);
      const light = g.getGINode() as unknown as TextureNode, shade = g.getAONode() as unknown as TextureNode, input = small(vec4((light.sample(uv()) as unknown as V4).rgb.mul(Math.PI), shade.sample(uv()).r.oneMinus()));
      const seen = sized(steady(freesNormals(renderer, temporalReproject(input as never, h.depth as never, h.normal as never, h.motion as never, camera, { mode: 'diffuse', accumulate: false, normalDecode: decode } as never))), half), clean = sized(steady(recurrentDenoise(seen as never, camera, { depth: h.depth, normal: facing, raw: input, mode: 'diffuse', accumulate: true } as never)), half);
      seen.setHistoryTexture(clean); clean.radius.value = 2.5; seen.maxFrames.value = 24; owned.push(seen, clean); histories.push(seen); context = builtinIndirectDiffuseContext(drawn(spread(clean.getTextureNode() as unknown as TextureNode, h, surfaces) as unknown as Node).sample(screenUV) as never, context as never);
    }
    if (e.contact) {
      // Two short-range darkenings that keep wheels, feet and signs on the ground: ambient light in narrow gaps, and the sun behind small things.
      const a = sized(steady(ao(depth as never, normal as never, camera)), inner); a.resolutionScale = 0.5; a.radius.value = 0.32; a.thickness.value = 0.5; a.samples.value = 10; a.distanceExponent.value = 1.4; owned.push(a);
      const s = sized(steady(sss(depth as never, camera, sun as never)), inner); s.resolutionScale = 0.5; s.maxDistance.value = 0.45; s.thickness.value = 0.18; s.quality.value = 0.22; s.shadowIntensity.value = 0.85; s.useTemporalFiltering = true; owned.push(s);
      // Both travel in one picture: street materials have a single sampler left.
      const px = vec2(float(2).div(size.x), 0), py = vec2(0, float(2).div(size.y)), ta = a.getTextureNode() as unknown as TextureNode, ts = s.getTextureNode() as unknown as TextureNode;
      const h = drawn(soft(depth, camera, px as unknown as V2, (at) => vec2((ta.sample(at as never) as unknown as V4).r, (ts.sample(at as never) as unknown as V4).r) as unknown as V2)), v = drawn(soft(depth, camera, py as unknown as V2, (at) => (h.sample(at as never) as unknown as V4).rg as unknown as V2)), both = v.sample(screenUV) as unknown as V4;
      context = builtinShadowContext(both.g as never, sun as never, builtinAOContext(both.r as never, context as never) as never);
    }
    if (e.reflections) {
      // One ray for each block of four pixels, from another of them in every frame. The pixels share the rays that fit their surface, and the frames before fill the gaps.
      const s = sized(steady(ssr(reprojectedBeauty(picture, pre) as never, depth as never, normal as never, { camera, stochastic: true, roughnessNode: mr.g, binaryRefine: true } as never)), inner);
      s.resolutionScale = 0.5; s.quality.value = e.rayQuality; s.maxDistance.value = 32; s.thickness.value = 0.25; s.maxLuminance.value = 9; (s as unknown as { stepExponent: number }).stepExponent = 2; s.mirrorBias.value = 0.35; s.screenEdgeFade.value = 0.25;
      const rays = steady(shareRays(s.getTextureNode() as unknown as TextureNode, s.getHitDistanceNode() as unknown as TextureNode, visiting(s, (s as unknown as { _ssrMaterial: object })._ssrMaterial), surfaces, inner, [RGBAFormat, RedFormat])), [found, hit] = rays.out;
      const seen = sized(steady(freesNormals(renderer, temporalReproject(found as never, depth as never, packed as never, motion as never, camera, { mode: 'specular', accumulate: false, normalDecode: decode, hitDistance: hit } as never))), inner), clean = sized(steady(recurrentDenoise(seen as never, camera, { depth, normal, raw: found, hitDistance: hit, metalRoughness: mr, mode: 'specular', accumulate: true } as never)), inner);
      seen.setHistoryTexture(clean); seen.maxFrames.value = 16; clean.radius.value = 1.5; owned.push(s, rays, seen, clean); histories.push(seen); context = builtinIndirectSpecularContext((clean.getTextureNode() as unknown as TextureNode).sample(screenUV) as never, context as never);
    }
    if (context) (picture as unknown as { contextNode: Node }).contextNode = context;
  } else { depth = picture.getTextureNode('depth') as TextureNode; viewZ = picture.getViewZNode() as unknown as F; }

  let mirror: { getTextureNode(): TextureNode } | null = null; const raw = picture.getTextureNode('output') as unknown as V4; let c = raw;
  if (e.shafts && shaftLight) {
    // By day, at night and in rain the sun gives no shafts, and nothing of them would be mixed in.
    const none = (): boolean => U.fogSun.value <= FAINT, g = resting(sized(godrays(depth as never, camera, shaftLight as never), inner), none); g.raymarchSteps.value = 40; g.density.value = 0.3; g.maxDensity.value = 0.3; g.distanceAttenuation.value = 1; g.resolutionScale = 0.5; const b = resting(bilateralBlur(g.getTextureNode() as never), none); owned.push(g, b);
    const mixed = depthAwareBlend(raw as never, b.getTextureNode() as never, depth as never, camera, { blendColor: vec3(U.sunColour).mul(0.09) } as never) as unknown as V4; c = drawn(Fn(() => { const out = vec4(raw).toVar(); If((U.fogSun as unknown as F).greaterThan(FAINT), () => { out.assign(mix(raw, mixed, smoothstep(FAINT, 0.25, U.fogSun)) as never); }); return out; })()) as unknown as V4; // a texture as large as the picture: the temporal pass takes its size from it
  }
  if (temporal && motion) { const t = upscale ? new Upscaler(c as never, depth, motion, camera) : traa(c as never, depth as never, motion as never, camera);
    // The upscaler of three.js keeps old values of outlines unchecked wherever the depth seems unchanged. With the picture shaking by parts of a pixel that left dotted edges on poles and signs. The two limits also decide what counts as newly uncovered, so the upscaler here goes without them: old values are held back only by having to fit the pixels around them, as in most games.
    owned.push(t); histories.push(t); c = t as unknown as V4; if (e.glass) mirror = t as unknown as { getTextureNode(): TextureNode }; }
  // Rain is drawn after the temporal pass: it has no motion vectors and would smear.
  // The depth behind a drop or a halo has to be read at the pixel: a plain pass texture would use the coordinates of the small quad itself.
  const behind = (getViewPosition(screenUV as never, (depth.sample(screenUV as never) as unknown as V4).r as never, cameraProjectionMatrixInverse as never) as unknown as V3).z as unknown as F;
  rain.material.maskNode = positionView.z.greaterThan(behind) as never; halo.build(behind); const drops = pass(rain.scene, camera, { samples: 0, depthBuffer: false } as never) as PassNode; drops.name = 'Rain'; owned.push(drops);
  // On a dry day there is nothing in this picture. Then it shrinks to a few black pixels and is left alone until something falls or glows again.
  const wet = uniform(0), dry = (): boolean => { let any = 0; for (const o of rain.scene.children) if (o.visible) { any = 1; break; } const was = wet.value; if (!any && was === 0) return true; wet.value = any; drops.setResolutionScale(any ? 1 : SPECK); return false; }; wet.value = 1; resting(drops, dry);
  const fall = drops.getTextureNode('output') as TextureNode, way = motion && e.motionBlur ? (motion as unknown as V4).xy.mul(vec2(0.5, -0.5)).mul(0.32) as unknown as V2 : null, seen = c as unknown as { getTextureNode?(): TextureNode };
  c = way && seen.getTextureNode ? movingSum(seen.getTextureNode(), fall, wet as unknown as F, way, canvas as unknown as V2) : c.add(vec4((fall as unknown as V4).rgb, 0)) as unknown as V4;
  if (e.bloom) { const src = drawn(c as unknown as Node, null), b = bloom(src as never, 0.016, 0.55, 0); b.setResolutionScale(e.bloomScale); owned.push(b); const least = HALVED / e.bloomScale, fit = b.setSize.bind(b); b.setSize = (w, h) => fit(Math.max(least, w), Math.max(least, h));
    // A lens spreads a fixed share of all light, so nothing is added and no brightness is singled out.
    c = (src as unknown as V4).mul(0.955).add(b as unknown as V4) as unknown as V4; }
  // White balance: by night the picture is set for the street lamps, so they read warm white and the sky turns blue.
  const balanced = c.rgb.mul(mix(vec3(1), vec3(0.87, 1, 1.3), smoothstep(0.5, 1, U.night)));
  let g = renderOutput(vec4(balanced, 1) as never, AgXToneMapping, SRGBColorSpace) as unknown as V4;
  // Contrast and colour that the neutral AgX curve leaves out, with a cooler shadow at night.
  let rgb = saturation(g.rgb as never, 1.24) as unknown as V3; rgb = rgb.sub(0.5).mul(1.14).add(0.5).max(0) as unknown as V3; const l = luminance(rgb as never); rgb = rgb.mul(mix(vec3(1), mix(vec3(0.94, 0.985, 1.07), vec3(1.02, 1, 0.975), smoothstep(0.05, 0.6, l)), U.night.mul(0.8).add(0.2))) as unknown as V3; g = vec4(rgb, 1) as unknown as V4;
  if (e.antialias === 'fxaa') g = fxaa(drawn(g as unknown as Node, null) as never) as unknown as V4;
  if (e.sharpen > 0) g = crisp(drawn(g as unknown as Node, null), e.sharpen);
  const q = screenUV.sub(0.5); P.outputColorTransform = false; P.outputNode = vec4(g.rgb.mul(q.dot(q).mul(-0.34).add(1)).add(interleavedGradientNoise(screenCoordinate as never).sub(0.5).div(255)), 1) as never;
  const draw = mending(renderer, scene, camera, () => { P.render(); }); let unseen = false;
  return { render: () => { if (unseen) return; setScreen(mirror ? depth.value : null, mirror ? mirror.getTextureNode().value : null); draw(); }, resize(w, h, z) { unseen = !(w >= VISIBLE && h >= VISIBLE); if (unseen) return; scale = z; for (const p of scaled) p.setResolutionScale(z); size.value.set(Math.floor(w * z), Math.floor(h * z)); canvas.value.set(w, h); wet.value = 1; },
    restart() { for (const h of histories as { _historyRenderTarget: { setSize(w: number, h: number): void } }[]) h._historyRenderTarget.setSize(1, 1); }, dispose() { /* the glass must not hold on to pictures that are gone */ setScreen(null, null); for (const o of owned) o.dispose?.(); P.dispose(); } };
}
