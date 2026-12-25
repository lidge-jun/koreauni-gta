/** Shaders of 'campus_living_fx'. All outlines are computed in the shader, so the module owns no texture. */
import { DoubleSide, MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { abs, atan, attribute, exp, fract, length, max, mix, mx_noise_float, smoothstep, step, uniform, uv, vec2 } from 'three/tsl';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V4 = Node<'vec4'>;

/** aLook of the leaves. */
export const GINKGO = 0, MAPLE = 1;
/** aLook of the water: a drop, or MIST plus a seed in [0, 1) for a soft cloud of spray. */
export const DROP = 0, MIST = 1;

export interface LivingFxMaterials {
  readonly steam: MeshBasicNodeMaterial;
  readonly leaf: MeshStandardNodeMaterial;
  readonly mist: MeshBasicNodeMaterial;
  update(night: number): void;
  dispose(): void;
}

/** rgb and opacity of the card */
const tint = (): V4 => attribute('aTint', 'vec4') as unknown as V4;
const look = (): F => attribute('aLook', 'float') as unknown as F;
/** -1..1 over the card */
const across = (): V2 => uv().sub(0.5).mul(2) as unknown as V2;

function unlit(name: string): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial();
  m.name = 'campus_living_fx.' + name;
  m.transparent = true;
  m.depthWrite = false;
  m.side = DoubleSide;
  return m;
}

/** Torn, soft-edged cloud. The seed moves the noise, so no two puffs look the same. */
const cloud = (p: V2, seed: F): F => {
  const at = p.mul(1.35).add(vec2(seed.mul(17.3), seed.mul(41.9)));
  const torn = mx_noise_float(at).mul(0.34).add(mx_noise_float(at.mul(2.6)).mul(0.16));
  return smoothstep(0.92, 0.05, length(p).add(torn)).mul(smoothstep(1, 0.7, length(p))) as unknown as F;
};

function createSteam(): MeshBasicNodeMaterial {
  const m = unlit('steam'), t = tint(), p = across();
  m.colorNode = t.rgb.mul(p.y.mul(0.1).add(0.92)) as never;
  m.opacityNode = cloud(p, look()).mul(t.a) as never;
  return m;
}

function createMist(): MeshBasicNodeMaterial {
  const m = unlit('plaza_mist'), t = tint(), p = across(), kind = look();
  // A drop is a short streak with a bright core, the spray a soft cloud.
  const drop = exp(p.x.mul(p.x).mul(-3.5)).mul(smoothstep(1, 0.35, length(p)));
  const shape = mix(drop, cloud(p, kind.sub(MIST)), step(0.5, kind));
  m.colorNode = t.rgb as never;
  m.opacityNode = shape.mul(t.a) as never;
  return m;
}

function createLeaf(day: F): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial(), t = tint(), p = across();
  m.name = 'campus_living_fx.leaf_wake';
  m.transparent = true;
  m.depthWrite = false;
  m.side = DoubleSide;
  m.metalness = 0;
  m.roughness = 0.8;
  // Ginkgo: a fan over a thin stalk, split in the middle.
  const f = p.add(vec2(0, 0.45)), turn = abs(atan(f.x, f.y));
  const fan = smoothstep(1.3, 1.22, length(f).add(smoothstep(0.16, 0, turn).mul(0.3))).mul(smoothstep(1.08, 0.98, turn));
  // Maple: five pointed lobes, 63 degrees apart, that grow shorter towards the stalk. lobe is 1 on a tip and 0 in a notch.
  const q = p.add(vec2(0, 0.22)), angle = abs(atan(q.x, q.y)), lobe = abs(fract(angle.div(1.1).add(0.5)).sub(0.5)).mul(-2).add(1);
  const star = smoothstep(0.05, -0.05, length(q).sub(lobe.pow(1.5).mul(0.66).add(0.42).mul(mix(1.08, 0.62, smoothstep(0.5, 2.5, angle)))));
  const stalk = smoothstep(0.06, 0.025, abs(p.x)).mul(step(p.y, -0.3)).mul(step(-0.96, p.y));
  m.colorNode = t.rgb as never;
  // Thin leaves let daylight through, so they do not turn black against the sky.
  m.emissiveNode = t.rgb.mul(day).mul(0.3) as never;
  m.opacityNode = max(mix(fan, star, step(0.5, look())), stalk).mul(t.a) as never;
  return m;
}

export function createLivingFxMaterials(): LivingFxMaterials {
  const day = uniform(1), steam = createSteam(), leaf = createLeaf(day as unknown as F), mist = createMist();
  return {
    steam, leaf, mist,
    update(night) { day.value = 1 - 0.9 * night; },
    dispose() { for (const m of [steam, leaf, mist]) m.dispose(); },
  };
}
