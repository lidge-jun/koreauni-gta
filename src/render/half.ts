import { AlwaysDepth, DepthTexture, HalfFloatType, NearestFilter, Node as NodeBase, NodeMaterial, NodeUpdateType, QuadMesh, RendererUtils, RenderTarget, RGBAFormat, Vector2 } from 'three/webgpu';
import type { Node, NodeBuilder, NodeFrame, PassNode, PerspectiveCamera, PixelFormat, TextureNode, WebGPURenderer } from 'three/webgpu';
import { context, depthToViewZ, Fn, float, ivec2, mix, outputStruct, passTexture, property, reference, textureSize, uv, vec2, vec3, vec4 } from 'three/tsl';

type F = Node<'float'>; type V2 = Node<'vec2'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>; type Share = () => number;
const quad = new QuadMesh(new NodeMaterial()), size = new Vector2(), TAPS = [[0, 0], [1, 0], [0, 1], [1, 1]] as const;
/** One full-screen pass with several results, at a share of the canvas size. */
export class ScreenPass extends NodeBase {
  static get type(): string { return 'ScreenPass'; }
  readonly out: readonly TextureNode[]; readonly outDepth: TextureNode | null; private readonly target: RenderTarget; private readonly material = new NodeMaterial(); private readonly share: Share; private readonly draw: () => { colours: Node[]; depth?: Node }; private state: unknown;
  constructor(name: string, share: Share, formats: readonly PixelFormat[], draw: () => { colours: Node[]; depth?: Node }, depthLike?: DepthTexture) {
    super('vec4'); this.share = share; this.draw = draw; (this as unknown as { updateBeforeType: string }).updateBeforeType = NodeUpdateType.FRAME; let depth: DepthTexture | undefined; if (depthLike) { depth = new DepthTexture(1, 1, depthLike.type); depth.format = depthLike.format; depth.name = name + ' / Depth'; }
    this.target = new RenderTarget(1, 1, { count: formats.length, type: HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: Boolean(depth), ...(depth ? { depthTexture: depth } : {}) }); this.target.textures.forEach((t, i) => { t.name = name + ' / ' + i; t.format = formats[i]!; });
    this.material.name = name; this.material.depthFunc = AlwaysDepth; this.material.depthTest = this.material.depthWrite = Boolean(depth); this.out = this.target.textures.map((t) => passTexture(this as never, t) as unknown as TextureNode); this.outDepth = depth ? passTexture(this as never, depth) as unknown as TextureNode : null;
  }
  override updateBefore(frame: NodeFrame): undefined {
    const r = frame.renderer as WebGPURenderer; this.state = RendererUtils.resetRendererState(r, this.state as never); r.getDrawingBufferSize(size).multiplyScalar(this.share()).floor(); this.target.setSize(size.x, size.y);
    r.setRenderTarget(this.target); quad.material = this.material; quad.name = this.material.name; quad.render(r); RendererUtils.restoreRendererState(r, this.state as never); return undefined;
  }
  override setup(builder: NodeBuilder): Node {
    const { colours, depth } = this.draw(); this.material.contextNode = context((builder as unknown as { getSharedContext(): object }).getSharedContext()) as never; if (depth) this.material.depthNode = depth as never;
    this.material.fragmentNode = outputStruct(...colours as never[]) as never; this.material.needsUpdate = true; return this.out[0] as unknown as Node;
  }
  override dispose(): void { this.target.dispose(); this.material.dispose(); super.dispose(); }
}

/** What the pre-pass knows about the surface in a pixel. */
export interface Surfaces { depth: TextureNode; normalAt(at: V2): V3; roughnessAt(at: V2): F; /** unpacks a stored normal */ decode(texel: V4): V3; camera: PerspectiveCamera }
const viewZOf = (camera: PerspectiveCamera) => { const near = reference('near', 'float', camera), far = reference('far', 'float', camera); return (d: F): F => depthToViewZ(d as never, near as never, far as never, camera as never) as unknown as F; };
const read = (t: TextureNode, at: V2): V4 => t.sample(at as never) as unknown as V4;
/** How far another point is from this surface, 1 on it and falling to 0 within a few percent of the distance to the eye. */
const near = (z: F, other: F): F => other.sub(z).abs().div(z.abs().mul(0.02).add(0.02)).negate().exp() as unknown as F;

export interface Half { pass: ScreenPass; depth: TextureNode; normal: TextureNode; motion: TextureNode }
/**
 * Depth, normal and motion of the pre-pass at half its size. Light bounced between walls changes slowly over a surface, so it is worked out
 * for a quarter of the pixels and laid over the surfaces again by spread(). Each pixel keeps the nearest of its four, never a mixture of two surfaces.
 */
export function halfPrepass(pre: PassNode, share: Share): Half {
  const depth = pre.getTextureNode('depth') as TextureNode, normal = pre.getTextureNode('output') as TextureNode, motion = pre.getTextureNode('velocity') as TextureNode, load = (t: TextureNode, at: unknown): V4 => (t as unknown as { load(at: unknown): V4 }).load(at);
  const pass = new ScreenPass('Half pre-pass', share, [normal.value.format as PixelFormat, RGBAFormat], () => {
    const first = ivec2((uv() as unknown as V2).mul(vec2(textureSize(depth as never) as never)).sub(0.5) as never).toConst() as unknown as Node<'ivec2'>;
    const pick = Fn(() => { const best = vec4(1e9, 0, 0, 0).toVar(); for (const [x, y] of TAPS) { const d = load(depth, first.add(ivec2(x, y) as never)).r; best.assign(d.lessThan(best.x).select(vec4(d as never, x, y, 0) as never, best as never) as never); } return best; })().toConst() as unknown as V4, at = first.add(ivec2(pick.yz as never) as never);
    return { colours: [load(normal, at), load(motion, at)] as unknown as Node[], depth: pick.x as unknown as Node };
  }, pre.renderTarget.depthTexture as DepthTexture);
  return { pass, depth: pass.outDepth!, normal: pass.out[0]!, motion: pass.out[1]! };
}

/** Brings a picture at half size back to the full one: each pixel listens to the four nearest results, but only to those on its own surface. */
export function spread(light: TextureNode, half: Half, s: Surfaces): V4 {
  const viewZ = viewZOf(s.camera);
  return Fn(() => {
    const here = uv() as unknown as V2, z = viewZ(read(s.depth, here).r as unknown as F).toConst() as unknown as F, n = s.normalAt(here).toConst(), count = vec2(textureSize(half.depth as never) as never).toConst() as unknown as V2, p = here.mul(count).sub(0.5).toConst(), base = p.floor().toConst(), f = p.fract().toConst(), sum = vec4(0).toVar(), total = vec4(0).toVar();
    for (const [x, y] of TAPS) {
      const at = base.add(vec2(x, y)).add(0.5).div(count).toConst() as unknown as V2, share = (x ? f.x : f.x.oneMinus()).mul(y ? f.y : f.y.oneMinus()), w = share.add(0.01).mul(near(z, viewZ(read(half.depth, at).r as unknown as F))).mul(s.decode(read(half.normal, at)).dot(n).max(0).pow(8).add(0.001)).add(1e-6).toConst();
      sum.addAssign(read(light, at).mul(w) as never); total.addAssign(w as never);
    }
    return sum.div(total);
  })() as unknown as V4;
}

/**
 * Hands the rays of a reflection pass at half size to the pixels of the full picture. A pixel takes the rays that started on a surface like its own
 * and near it. On wet asphalt smooth and rough grains lie side by side, and a mirror image must not leak from one to the other.
 */
export function shareRays(colour: TextureNode, distance: TextureNode, traced: (at: V2) => V2, s: Surfaces, share: Share, formats: readonly PixelFormat[]): ScreenPass {
  const viewZ = viewZOf(s.camera);
  return new ScreenPass('Shared rays', share, formats, () => {
    const sum = property('vec4', 'raySum') as unknown as V4 & { assign(n: Node): void; addAssign(n: Node): void }, best = property('vec2', 'rayBest') as unknown as V2 & { assign(n: Node): void };
    const colours = Fn(() => {
      const here = uv() as unknown as V2, z = viewZ(read(s.depth, here).r as unknown as F).toConst() as unknown as F, n = s.normalAt(here).toConst(), r = s.roughnessAt(here).toConst(), count = vec2(textureSize(colour as never) as never).toConst() as unknown as V2, base = here.mul(count).sub(0.5).floor().toConst(), total = vec2(0).toVar(); sum.assign(vec4(0)); best.assign(vec2(0));
      for (const [x, y] of TAPS) {
        const at = base.add(vec2(x, y)).add(0.5).div(count).toConst() as unknown as V2, from = traced(at).toConst() as unknown as V2, apart = from.sub(here).mul(count).toConst();
        const rough = r.div(0.35).clamp(0, 1), lum = read(colour, at).xyz.dot(vec3(0.2126, 0.7152, 0.0722));
        // Rough grains listen to all four rays and give a single very bright one less say, or it would stay as a coloured speck.
        const w = apart.dot(apart).mul(mix(float(-3), float(-0.5), rough)).exp().div(lum.mul(rough).mul(10).add(1)).mul(near(z, viewZ(read(s.depth, from).r as unknown as F))).mul(s.normalAt(from).dot(n).max(0).pow(32).add(0.001)).mul(s.roughnessAt(from).sub(r).abs().mul(-24).exp().add(0.001)).add(1e-6).toConst();
        sum.addAssign(read(colour, at).mul(w) as never); total.addAssign(w as never); best.assign(w.greaterThan(best.x).select(vec2(w as never, read(distance, at).r as never) as never, best as never) as never);
      }
      return sum.div(total.x);
    })(); return { colours: [colours as unknown as Node, best.y as unknown as Node] };
  });
}
