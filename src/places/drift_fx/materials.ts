/** Shaders of 'drift_fx'. Outlines, wisps and tread are computed in the shader, so the module owns no texture. */
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { abs, attribute, cos, length, mix, mx_noise_float, positionWorld, smoothstep, uv, vec2, vec3 } from 'three/tsl';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V4 = Node<'vec4'>;

const card = (): V4 => attribute('aCard', 'vec4') as unknown as V4;
/** -1..1 over the card */
const across = (): V2 => uv().sub(0.5).mul(2) as unknown as V2;

function unlit(name: string): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial();
  m.name = 'drift_fx.' + name;
  m.transparent = true;
  m.depthWrite = false;
  return m;
}

/** aCard: brightness, 0 smoke .. 1 spray, opacity, seed in [0, 1). */
export function createSmokeMaterial(): MeshBasicNodeMaterial {
  const m = unlit('smoke'), c = card(), p = across(), seed = c.w as unknown as F;
  // A soft ball whose rim is torn by two sizes of noise. The seed moves the noise, so no two puffs look the same.
  const at = p.mul(1.25).add(vec2(seed.mul(23.7), seed.mul(51.3)));
  const torn = mx_noise_float(at).mul(0.36).add(mx_noise_float(at.mul(2.7)).mul(0.17)), r = length(p);
  const shape = smoothstep(0.95, 0.02, r.add(torn)).mul(smoothstep(1, 0.66, r));
  // Lit from above, darker where the cloud is thick.
  const shade = p.y.mul(0.1).add(0.93).sub(torn.mul(0.16));
  m.colorNode = mix(vec3(0.8, 0.8, 0.81), vec3(0.58, 0.66, 0.72), c.y).mul(c.x).mul(shade) as never;
  m.opacityNode = shape.mul(c.z) as never;
  return m;
}

/** aCard: opacity where the piece begins, opacity where it ends, seed, not used. */
export function createMarkMaterial(): MeshBasicNodeMaterial {
  const m = unlit('skid_marks'), c = card(), x = abs(across().x), at = positionWorld.xz as unknown as V2;
  // Lies 2.5 cm above the road. The offset keeps far marks from flickering against it.
  m.polygonOffset = true;
  m.polygonOffsetFactor = -3;
  m.polygonOffsetUnits = -6;
  const tread = cos(x.mul(11)).mul(0.13).add(0.87), rim = smoothstep(1, 0.7, x);
  // Rubber sticks to the top of the stones only. The grain hangs on the road, so it runs on from piece to piece.
  const grain = mx_noise_float(at.mul(24)).mul(0.22).add(mx_noise_float(at.mul(5)).mul(0.14)).add(0.86);
  m.colorNode = vec3(0.012, 0.012, 0.013) as never;
  m.opacityNode = mix(c.x, c.y, uv().y).mul(rim).mul(tread).mul(grain).clamp(0, 1) as never;
  return m;
}
