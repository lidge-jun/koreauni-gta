import type { Node } from 'three/webgpu';
import { float, floor, fract, fwidth, hash, max, mix, positionView, smoothstep, step, uv, vec2 } from 'three/tsl';
import { U } from '../uniforms.ts';
import { noise } from './street.ts';

type F = Node<'float'>; type V2 = Node<'vec2'>;
export interface Micro { /** slope */ bend: V2; /** added to the roughness */ rough: F; /** multiplies the colour */ tone: F }
/**
 * What a scan of 1 to 2 mm per texel cannot hold: sand between the stones, brushing on metal, dull mortar beside smoother brick, and
 * single grains that catch a lamp. All of it fades by 15 m and before it gets finer than a pixel, so it never crawls.
 */
export function micro(height: F, ground: boolean, metal: F | null, puddle: F): Micro {
  const at = uv() as unknown as V2, px = max(fwidth(at.x), fwidth(at.y)), near = smoothstep(15, 5, positionView.z.negate()).mul(U.micro), fine = smoothstep(0.006, 0.0015, px).mul(near), mid = smoothstep(0.02, 0.005, px).mul(near), steel = metal ?? float(0), stone = steel.oneMinus();
  const a = noise(at.mul(5.3) as unknown as V2), b = noise(vec2(at.y, at.x).mul(1.9).add(0.31) as unknown as V2), brushed = noise(vec2(at.x.mul(0.35), at.y.mul(9.7)) as unknown as V2).b.sub(0.5).mul(steel).mul(mid);
  let bend = vec2(a.b.sub(0.5).mul(0.34).mul(fine).add(b.a.sub(0.5).mul(0.2).mul(mid)), a.a.sub(0.5).mul(0.34).mul(fine).add(b.b.sub(0.5).mul(0.2).mul(mid))).mul(stone).add(vec2(0, brushed.mul(0.22))) as unknown as V2, rough = a.b.sub(0.5).mul(0.2).mul(fine).add(height.sub(0.5).mul(-0.22).mul(mid)).mul(stone).add(brushed.mul(0.3)) as unknown as F;
  if (ground) {
    // Broken stone faces: few cells of 7 mm lie flat enough to shine, each tilted its own way.
    const cell = floor(at.div(0.007)), id = cell.x.mul(127.1).add(cell.y.mul(311.7)), glint = step(0.982, hash(id.add(4000))).mul(smoothstep(0.42, 0.2, fract(at.div(0.007)).sub(0.5).length())).mul(smoothstep(0.007, 0.002, px)).mul(near).mul(puddle.oneMinus());
    bend = mix(bend, vec2(hash(id.add(17)), hash(id.add(91))).sub(0.5).mul(0.9), glint) as unknown as V2; rough = rough.sub(glint.mul(0.6)) as unknown as F;
  }
  const tone = float(1).add(a.b.sub(0.5).mul(0.24).mul(fine)).add(b.b.sub(0.5).mul(0.16).mul(mid)).toVar();
  return { bend: bend.toVar() as unknown as V2, rough: rough.toVar() as unknown as F, tone: tone as unknown as F };
}
