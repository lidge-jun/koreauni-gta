import { LightingNode, Node as NodeBase } from 'three/webgpu';
import type { Node, NodeBuilder, Texture } from 'three/webgpu';
import { float, luminance, mix, normalWorld, pmremTexture, positionViewDirection, cameraWorldMatrix, normalView, roughness, vec3 } from 'three/tsl';
import { refreshAll } from './materials/still.ts';
import { U } from './uniforms.ts';
import { probe, probeWeight, skyShare } from './volumes.ts';

type F = Node<'float'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
type SkyRead = { value: Texture };
/** Everything that reads the sky picture. Held weakly: streets and landmarks come and go, and a list that kept them would only ever grow. */
let skyMap: Texture | null = null, skyReads: WeakRef<SkyRead>[] = [], sweepAt = 64;
const follow = (n: SkyRead): void => { if (skyReads.length >= sweepAt) { skyReads = skyReads.filter((r) => r.deref()); sweepAt = Math.max(64, skyReads.length * 2); } skyReads.push(new WeakRef(n)); };
/** Points every material at a new picture of the sky. */
export function setSkyMap(t: Texture): void { skyMap = t; refreshAll(); for (const r of skyReads) { const n = r.deref(); if (n) n.value = t; } }
/** Call before a sky picture is freed. New materials then ask for the next picture and fail loudly without one. */
export function dropSkyMap(t: Texture): void { if (skyMap === t) skyMap = null; }
const sky = (dir: V3, blur: F): V3 => {
  if (!skyMap) throw new Error('the sky picture is read before it exists');
  const n = pmremTexture(skyMap, dir, blur); follow(n as unknown as SkyRead);
  // A matt surface gathers the whole sky and its haze, which is greyer than the deep blue of the picture; a mirror keeps the colour.
  const c = n as unknown as V3; return mix(c, vec3(luminance(c)), blur.mul(0.55)).mul(U.sky).add(vec3(U.fill).mul(blur)) as unknown as V3;
};
/** Baked probe light from one direction. above: sky colour that way. */
const probes = (dir: V3, blur: F, above: V3): V3 => {
  const bounced = probe(4, dir, blur).mul(U.sets.x).add(probe(5, dir, blur).mul(U.sets.y)), open = probe(3, dir, blur);
  // Four numbers per probe cannot tell a lit wall from the dark sky above it. Where a mirror looks at open sky, lamp light is held back.
  const walls = mix(open.clamp(0, 1).oneMinus().pow(2), float(1), blur); return above.mul(open).add(vec3(U.sunColour).mul(bounced)).add(vec3(probe(0, dir, blur), probe(1, dir, blur), probe(2, dir, blur)).mul(U.sets.z).mul(walls)) as unknown as V3;
};
/** Sky colour from one direction, without anything in the way. */
export const skyLight = (dir: V3, blur: F): V3 => sky(dir, blur);
/** Lamp light alone, for rain and mist. */
export const lampLight = (dir: V3): V3 => vec3(probe(0, dir, float(1) as unknown as F), probe(1, dir, float(1) as unknown as F), probe(2, dir, float(1) as unknown as F)).mul(U.sets.z).mul(probeWeight) as unknown as V3;
/**
 * Light from one direction without shadow maps: open sky where the place sees it, lit streets and walls where it does not,
 * and baked probes where they exist. blur 0 is a mirror, 1 a matt surface.
 */
export const ambient = (dir: V3, blur: F): V3 => {
  const open = skyShare(dir, blur), above = sky(dir, blur), coarse = above.mul(open).add(vec3(U.bounce).mul(open.oneMinus())); return mix(coarse, probes(dir, blur, above), probeWeight) as unknown as V3;
};

interface EnvContext { getUV?: (n: Node, b: NodeBuilder) => V3; getTextureLevel?: (n: Node) => F }
/** The same light for models of other lanes. scene.environmentNode reaches every standard and physical material. */
export class AmbientNode extends NodeBase {
  static get type(): string { return 'AmbientNode'; }
  constructor() { super('vec3'); }
  override setup(builder: NodeBuilder): Node {
    const c = builder.context as unknown as EnvContext, dir = c.getUV?.(this as unknown as Node, builder) ?? normalWorld, blur = c.getTextureLevel?.(this as unknown as Node) ?? float(1);
    return ambient(dir as unknown as V3, blur as unknown as F) as unknown as Node;
  }
}

export interface Stored { /** arriving light divided by pi, times pi in setup */ diffuse: V3 | null; /** 0..1 */ occlusion: F | null; /** 0..1, rain reaches this surface */ rain?: F | null; /** picture of the street in clear glass, alpha 1 where it is known */ mirror?: V4 | null }
/** Ambient light of a street material: baked maps when the wall has them, otherwise the volumes. */
export class SurfaceLight extends LightingNode {
  static get type(): string { return 'SurfaceLight'; }
  private readonly stored: Stored;
  constructor(stored: Stored) { super(); this.stored = stored; }
  override setup(builder: NodeBuilder): undefined {
    const c = builder.context as unknown as { irradiance: V3; radiance: V3 }, { diffuse, occlusion } = this.stored, blur4 = roughness.mul(roughness).mul(roughness).mul(roughness);
    const reflected = mix(positionViewDirection.negate().reflect(normalView), normalView, blur4).normalize().transformDirection(cameraWorldMatrix) as unknown as V3;
    (c.irradiance as unknown as { addAssign(n: Node): void }).addAssign((diffuse ?? ambient(normalWorld as unknown as V3, float(1) as unknown as F).mul(Math.PI)) as unknown as Node);
    const far = ambient(reflected, roughness as unknown as F), near = this.stored.mirror, r = near ? (mix(far, near.rgb, near.a) as unknown as V3) : far; (c.radiance as unknown as { addAssign(n: Node): void }).addAssign((occlusion ? r.mul(occlusion) : r) as unknown as Node);
    return undefined;
  }
}
