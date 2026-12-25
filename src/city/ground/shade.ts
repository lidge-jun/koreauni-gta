/**
 * What the shader adds to the ground: wheel tracks and oil on asphalt, dry and fresh patches in lawns, stains on paving, and flat
 * fallen leaves. Two spare numbers of every ground vertex carry what it needs. On asphalt aWear.z is the place across the road and
 * aTint.a the traffic; on everything else aTint.a says how thickly leaves lie and aWear.z what colour they have.
 */
import type { Node } from 'three/webgpu';
import { abs, attribute, cos, float, floor, fract, fwidth, hash, max, mix, sin, smoothstep, step, vec2, vec3 } from 'three/tsl';
import { noise } from '../../render/materials/street.ts';
import { SURFACE_NAMES } from '../core/surface.ts';
import { ACROSS, LANE } from './noise.ts';

type F = Node<'float'>; type V2 = Node<'vec2'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
const is = (index: F, name: (typeof SURFACE_NAMES)[number]): F => { const n = SURFACE_NAMES.indexOf(name); return step(n - 0.5, index).mul(step(index, n + 0.5)) as unknown as F; };

/** Fresh and dry patches of a lawn, as a factor. Grass blades use the same one, so they grow out of the ground without a seam. */
export function lawnTone(at: V2): V3 {
  const broad = noise(at.div(vec2(23, 19)) as unknown as V2), small = noise(at.div(4.7) as unknown as V2), dry = smoothstep(0.34, 0.72, broad.r.mul(0.62).add(small.g.mul(0.38)));
  return mix(vec3(0.74, 0.93, 0.66), vec3(1.42, 1.16, 0.74), dry).mul(mix(float(0.86), float(1.12), small.b)) as unknown as V3;
}
/** Autumn colours from ginkgo gold over brown to maple red, linear. */
const leafHue = (t: F): V3 => mix(mix(vec3(0.68, 0.36, 0.035), vec3(0.3, 0.14, 0.04), smoothstep(0.1, 0.45, t)), vec3(0.32, 0.055, 0.02), smoothstep(0.5, 0.8, t)) as unknown as V3;
/** Number of a grid cell. hash() takes whole positive numbers only, and most of the map has negative coordinates, so cells are counted from 0 again every 512. Everything stays below 2^24, where a float still tells neighbours apart; MORE leads to further numbers for the same cell. */
const MORE = 2 ** 21;
const cellId = (c: V2, salt: number): F => { const w = c.sub(floor(c.div(512)).mul(512)); return w.x.add(w.y.mul(512)).add(salt * 262144) as unknown as F; };
/** One layer of leaves in a jittered grid. Returns the cover in x and a random tone in y. */
function leaves(at: V2, size: number, salt: number, share: F, px: F): V2 {
  // Every layer lies at its own angle, so that no rows show.
  const c0 = Math.cos(salt), s0 = Math.sin(salt), p = vec2(at.x.mul(c0).sub(at.y.mul(s0)), at.x.mul(s0).add(at.y.mul(c0))), q = p.div(size), c = floor(q), id = cellId(c as unknown as V2, Math.round(salt)), h = hash(id), turn = hash(id.add(MORE * 1)).mul(6.283), tone = hash(id.add(MORE * 2));
  const f = fract(q).sub(0.5).sub(vec2(hash(id.add(MORE * 3)), hash(id.add(MORE * 4))).sub(0.5).mul(0.56)), s = sin(turn), k = cos(turn), l = vec2(f.x.mul(k).add(f.y.mul(s)), f.y.mul(k).sub(f.x.mul(s))), long = mix(float(0.15), float(0.27), tone);
  // A pointed oval with a lobe on each side.
  const edge = abs(l.y).mul(2.1).add(l.x.mul(l.x).mul(2.6).div(long)).add(sin(l.x.mul(44)).mul(0.03)).sub(long), soft = px.div(size).add(0.02), mask = smoothstep(soft, soft.negate(), edge).mul(step(h, share)), far = share.mul(0.16);
  return vec2(mix(mask, far, smoothstep(0.012, 0.05, px)), tone) as unknown as V2;
}
/** c is the finished colour of the surface before dirt. */
export function groundDetail(c: V3, at: V2, wear: V4, spare: F): V3 {
  const index = (attribute('normal', 'vec4') as unknown as V4).w.mul(127) as unknown as F, px = max(fwidth(at.x), fwidth(at.y)) as unknown as F, big = noise(at.div(vec2(9.1, 12.7)) as unknown as V2), fine = noise(at.div(1.9) as unknown as V2);
  const asphalt = is(index, 'asphalt'), grass = is(index, 'grass'), stone = is(index, 'sidewalk').add(is(index, 'stonePaving')), brick = is(index, 'brickPaving'), open = stone.add(brick).add(grass) as unknown as F;
  // Tyres polish two strips in every lane and engines drip between them.
  const lane = abs(fract(wear.z.sub(0.5).mul(ACROSS / LANE)).mul(LANE).sub(LANE / 2)), tyre = smoothstep(0.42, 0.12, abs(lane.sub(0.8))), drip = smoothstep(0.42, 0.05, lane), traffic = spare.mul(asphalt);
  const worn = tyre.mul(mix(float(0.2), float(0.42), big.r)).add(drip.mul(smoothstep(0.42, 0.75, fine.g.mul(0.6).add(big.b.mul(0.4)))).mul(0.42)).mul(traffic), aged = mix(float(0.84), float(1.16), big.g.mul(0.7).add(fine.r.mul(0.3)));
  let out = c.mul(mix(float(1), aged.mul(worn.oneMinus()), asphalt)) as unknown as V3;
  out = out.mul(mix(vec3(1), lawnTone(at), grass)) as unknown as V3;
  // Paving: slabs weather in patches, and old gum leaves dark spots where people walk.
  const cell = at.div(0.31), g = cellId(floor(cell) as unknown as V2, 3), spot = fract(cell).sub(0.5).sub(vec2(hash(g), hash(g.add(MORE * 1))).sub(0.5).mul(0.7)).length(), gum = smoothstep(0.052, 0.03, spot).mul(step(hash(g.add(MORE * 2)), 0.13)).mul(smoothstep(0.02, 0.004, px)).mul(stone);
  out = out.mul(mix(vec3(1), mix(vec3(0.84, 0.83, 0.81), vec3(1.12, 1.1, 1.06), big.r.mul(0.6).add(fine.b.mul(0.4))), stone.add(brick))).mul(gum.mul(0.45).oneMinus()) as unknown as V3;
  // Leaves: wind leaves gaps, so the cover breaks up instead of fading evenly.
  const lying = spare.mul(open), share = smoothstep(0.02, 1, lying.mul(mix(float(0.35), float(1.5), fine.g))).mul(0.62) as unknown as F, a = leaves(at, 0.17, 0.5, share, px), b = leaves(at, 0.21, 1.9, share, px), d = leaves(at, 0.25, 4.1, share, px);
  for (const [n, light] of [[a, 0.72], [b, 0.88], [d, 1.05]] as const) out = mix(out, leafHue(wear.z.add(n.y.sub(0.5).mul(0.42)) as unknown as F).mul(mix(float(0.55), float(1.15), fract(n.y.mul(7.3)))).mul(light), n.x) as unknown as V3;
  return out;
}
