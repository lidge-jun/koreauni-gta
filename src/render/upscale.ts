import type { Node, NodeBuilder, NodeMaterial, PerspectiveCamera, RenderTarget, Texture, TextureNode } from 'three/webgpu';
import { float, Fn, If, ivec2, mix, safeHalfFloat, textureSize, uv, vec2, vec3, vec4 } from 'three/tsl';
import TAAUNode from 'three/addons/tsl/display/TAAUNode.js';
// @ts-expect-error the types of three.js leave this file out
import * as utils from 'three/addons/tsl/utils/TAAUtils.js';

type F = Node<'float'>; type V2 = Node<'vec2'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>; type I2 = Node<'ivec2'>;
interface Insides { _resolveMaterial: NodeMaterial; _historyTextureNode: TextureNode; _jitterOffset: V2; _reprojection: { depthNode: TextureNode; _previousDepthRenderTarget: RenderTarget; update(r: unknown): void } }
const { clipAABB, flickerReduction } = utils as { clipAABB(current: V4, history: V4, low: V4, high: V4): V4; flickerReduction(current: V4, history: V4, weight: F): V4 };
const load = (t: TextureNode, at: I2): V4 => (t as unknown as { load(at: I2): V4 }).load(at), sizeOf = (t: TextureNode): I2 => ivec2(textureSize(t as never) as never) as unknown as I2;
const within = (p: I2, last: I2): I2 => (p as unknown as { clamp(a: unknown, b: unknown): I2 }).clamp(ivec2(0), last);
/** The eight pixels around one, and itself first. */
const AROUND = [[0, 0], [-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const;

/** The pixel nearest to the eye among one and its eight neighbours, so that an outline moves with what is in front. */
const nearestOf = (depth: TextureNode, here: I2, size: I2): I2 => {
  // One gather reads four depths around a corner of the pixel, so four of them hold all nine.
  const four = (x: number, y: number): V4 => (depth.sample(vec2(here.add(ivec2(x, y) as never) as never).div(vec2(size as never)) as never) as unknown as { gather(): V4 }).gather().toConst() as unknown as V4, a = four(0, 0), b = four(1, 0), c = four(0, 1), d = four(1, 1), best = float(2).toVar(), at = ivec2(0).toVar();
  // In this order the first of two equal depths wins, as in three.js.
  for (const [x, y, z] of [[-1, -1, a.w], [-1, 0, a.x], [-1, 1, c.x], [0, -1, a.z], [0, 0, a.y], [0, 1, c.y], [1, -1, b.z], [1, 0, b.y], [1, 1, d.y]] as const) If(z.lessThan(best), () => { best.assign(z); at.assign(ivec2(x, y)); });
  return here.add(at) as unknown as I2;
};
/**
 * TAAUNode of three.js with depthThreshold and edgeDepthDiff at -1, see pipeline.ts. With these the depth of the frame before decides nothing
 * any more, yet it was copied and read for every pixel of the canvas. The nine depths around a pixel take four reads here. The colours that come
 * out are the same. Nobody reads the fourth value, so it is not worked out.
 */
export class Upscaler extends TAAUNode {
  static get type(): string { return 'Upscaler'; }
  constructor(beauty: TextureNode, depth: TextureNode, velocity: TextureNode, camera: PerspectiveCamera) {
    super(beauty, depth, velocity, camera); const r = (this as unknown as Insides)._reprojection;
    // Its size still tells when the picture changes, which starts the history anew.
    r.update = () => { const now = r.depthNode.value as Texture & { image: { width: number; height: number } }, was = r._previousDepthRenderTarget.depthTexture as unknown as typeof now; was.image.width = now.image.width; was.image.height = now.image.height; was.format = now.format; was.type = now.type; };
  }
  override setup(builder: NodeBuilder): Node {
    const out = (TAAUNode.prototype as unknown as { setup(b: NodeBuilder): Node }).setup.call(this, builder); (this as unknown as Insides)._resolveMaterial.fragmentNode = this.resolve() as never; return out;
  }
  private resolve(): V4 {
    const { _historyTextureNode: history, _jitterOffset: jitter } = this as unknown as Insides, beauty = this.beautyNode as TextureNode, motion = this.velocityNode as TextureNode, depth = this.depthNode as TextureNode;
    return Fn(() => {
      const here = uv() as unknown as V2, count = sizeOf(beauty).toConst() as unknown as I2, size = vec2(count as never).toConst() as unknown as V2, at = here.mul(size).toConst(), nearest = ivec2(at.sub(vec2(0.5).add(jitter)).round() as never).toConst() as unknown as I2, last = count.sub(1).toConst() as unknown as I2, inside = (p: I2): I2 => within(p, last);
      const was = here.sub(load(motion, inside(nearestOf(depth, nearest, count))).xy.mul(vec2(0.5, -0.5))).toConst() as unknown as V2, known = was.greaterThanEqual(0 as never).all().and(was.lessThanEqual(1 as never).all());
      // Lanczos over nine samples, as wide as a pixel of the canvas while there is a history to add to.
      const scale = known.select(vec2(sizeOf(history) as never).div(size).min(1.99), vec2(1)).toConst() as unknown as V2, sum = vec3(0).toVar(), weight = float(0).toVar(), first = vec3(0).toVar(), second = vec3(0).toVar(); let centre: V3, low: V3, high: V3;
      AROUND.forEach(([x, y], i) => {
        const p = nearest.add(ivec2(x, y) as never) as unknown as I2, away = at.sub(vec2(p as never).add(vec2(0.5).add(jitter))).mul(scale), d2 = away.dot(away), taper = d2.mul(0.25).oneMinus().max(0), w = d2.oneMinus().mul(taper.mul(taper)).mul(taper), c = safeHalfFloat(load(beauty, inside(p)) as never).rgb.toConst() as unknown as V3;
        if (i === 0) centre = low = high = c; else { low = low.min(c) as unknown as V3; high = high.max(c) as unknown as V3; } sum.addAssign(c.mul(w) as never); weight.addAssign(w as never); first.addAssign(c as never); second.addAssign(c.mul(c) as never);
      });
      const covered = weight.greaterThan(1e-5), now = covered.select(sum.div(weight.max(1e-5)).clamp(low! as never, high! as never), centre!) as unknown as V3, mean = first.div(AROUND.length) as unknown as V3;
      const moved = here.sub(was).mul(size).length().div(this.maxVelocityLength).saturate() as unknown as F, still = moved.oneMinus(), spread = second.div(AROUND.length).sub(mean.mul(mean)).max(0).sqrt().mul(mix(float(0.5), float(1), still.mul(still))), from = mean.sub(spread), to = mean.add(spread);
      const full = (v: unknown): V4 => vec4(v as never, 1) as unknown as V4, old = clipAABB(full(mean), full(safeHalfFloat(history.sample(was as never) as never).rgb), full(from), full(to)), share = covered.select(weight.mul(scale.x.mul(scale.y)), float(0)).mul(this.currentFrameWeight);
      return flickerReduction(full(now), old, known.select(share.add(moved).saturate(), float(1)) as unknown as F);
    })() as unknown as V4;
  }
}
