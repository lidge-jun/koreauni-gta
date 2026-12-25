/**
 * One material for many surfaces. Every vertex carries the number of its surface, and the shader looks up which scan it shows,
 * how large, how rough and how loose. The formulas follow src/render/materials/street.ts, so a wall looks the same as before,
 * but a whole street needs two or three draws instead of twenty.
 */
import { Color, Node as NodeBase, Vector4 } from 'three/webgpu';
import type { Material, MeshStandardNodeMaterial, Node, NodeBuilder, Texture } from 'three/webgpu';
import { attribute, float, floor, fract, fwidth, hash, int, materialColor, max, min, mix, normalMap, normalWorldGeometry, positionWorld, smoothstep, step, texture, uniformArray, uv, vec2, vec3 } from 'three/tsl';
import { StreetMaterial, noise } from '../render/materials/street.ts';
import type { Look } from '../render/materials/street.ts';
import { SURFACES } from '../render/materials/surfaces.ts';
import { U } from '../render/uniforms.ts';
import { SURFACE_ROWS } from './core/surface.ts';
import type { Family } from './core/surface.ts';

type F = Node<'float'>; type V2 = Node<'vec2'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
export interface Scans { albedo: Texture; detail: Texture }

const table = (f: (r: (typeof SURFACE_ROWS)[number]) => [number, number, number, number]): { element(i: Node): V4 } => uniformArray(SURFACE_ROWS.map((r) => new Vector4(...f(r))), 'vec4') as unknown as { element(i: Node): V4 };
const A = table(({ look: s }) => [s.layer, 1 / s.size, s.bump, s.keep]), B = table((r) => [r.rough, r.look.wear, r.look.loose ? 1 : 0, r.metal]), C = table(({ look: s, marked }) => [s.blocks?.[0] ?? 1, s.blocks?.[1] ?? 1, s.blocks ? 1 : 0, (s.ground ? 1 : 0) + (marked ? 2 : 0)]);
const row = (t: { element(i: Node): V4 }, name: string): V4 => (t.element(int((attribute('normal', 'vec4') as unknown as V4).w.mul(127).add(0.5)) as unknown as Node) as unknown as { toVarying(n: string): V4 }).toVarying(name);
const turned = (p: V2): V2 => vec2(p.x.mul(0.8).sub(p.y.mul(0.6)), p.x.mul(0.6).add(p.y.mul(0.8))).mul(0.41).add(vec2(0.37, 0.71)) as unknown as V2;

export interface Mixed extends Look { ground: F; marked: F; wear: F; metal: F }
/** What one pixel of a joined surface looks like. Colours are relative, mean 1. */
export function mixedLook(scans: Scans, family: Family): Mixed {
  const a = row(A, 'vSurfA'), b = row(B, 'vSurfB'), c = row(C, 'vSurfC'), layer = int(a.x.add(0.5)), at = uv() as unknown as V2, p = at.mul(a.y) as unknown as V2, ground = step(0.5, fract(c.w.mul(0.5)).mul(2)) as unknown as F;
  const read = (t: Texture, q: V2): V4 => (texture(t, q) as unknown as { depth(n: unknown): V4 }).depth(layer);
  const a0 = read(scans.albedo, p), d0 = read(scans.detail, p), big = noise(at.div(vec2(17.3, 13.1)) as unknown as V2), mid = noise(at.div(3.7) as unknown as V2), macro = mix(vec3(0.84, 0.83, 0.82), vec3(1.14, 1.12, 1.09), big.r.mul(0.65).add(mid.r.mul(0.35)));
  // A second reading, turned and enlarged, hides the repeat of loose surfaces. At a distance the broad patches do that job.
  let al = a0, bend = d0.xy.mul(2).sub(1) as unknown as V2, rough = d0.z as unknown as F;
  if (family !== 'town') { const k = smoothstep(0.38, 0.62, mid.g.mul(0.6).add(big.g.mul(0.4))).mul(b.z), q = turned(p), a1 = read(scans.albedo, q), d1 = read(scans.detail, q); al = mix(a0, a1, k.mul(0.75)) as unknown as V4; bend = mix(bend, d1.xy.mul(2).sub(1), k.mul(0.6)) as unknown as V2; rough = mix(rough, d1.z, k.mul(0.75)) as unknown as F; }
  let colour = mix(vec3(1), al.rgb.div(0.4), a.w).mul(macro) as unknown as V3, height = al.a as unknown as F, ao = d0.w as unknown as F; bend = bend.mul(a.z) as unknown as V2; rough = rough.add(b.x) as unknown as F;
  if (family === 'floor') {
    // Blocks in half-overlapping rows: open joints, rounded edges, small differences in tone and tilt.
    const line = floor(at.y.div(c.y)), x = at.x.div(c.x).add(fract(line.mul(0.5))), col = floor(x), l = fract(x).mul(c.x), d = fract(at.y.div(c.y)).mul(c.y), r = c.x.sub(l), u = c.y.sub(d), edge = min(min(l, r), min(d, u)), px = max(fwidth(at.x), fwidth(at.y));
    const near = smoothstep(0.012, 0.004, px), joint = smoothstep(float(0.0035).add(px), 0.0015, edge).mul(mix(float(0.3), float(1), near)).mul(c.z), pick = hash(col.mul(57.3).add(line.mul(113.7))), pick2 = hash(col.mul(17.9).sub(line.mul(71.3))), rim = smoothstep(0.011, 0.003, edge).mul(joint.oneMinus()).mul(near).mul(c.z);
    const side = vec2(step(l, edge).negate().add(step(r, edge)), step(d, edge).negate().add(step(u, edge))), tilt = vec2(pick.sub(0.5), pick2.sub(0.5)).mul(0.035).mul(c.z);
    colour = colour.mul(mix(float(1), mix(float(0.84), float(1.13), pick), c.z)).mul(mix(float(1), float(0.36), joint)) as unknown as V3; rough = rough.add(joint.mul(0.1)) as unknown as F; bend = bend.mul(joint.oneMinus()).add(side.mul(rim).mul(0.45)).add(tilt) as unknown as V2;
    height = mix(height, height.mul(0.6).add(pick.mul(0.25)).sub(joint.mul(0.6)).add(0.1), c.z) as unknown as F; ao = ao.mul(joint.mul(0.5).oneMinus()) as unknown as F;
  }
  return { colour: colour.toVar(), rough: rough.toVar(), bend: bend.toVar(), height: height.toVar(), ao: ao.toVar(), ground, marked: step(1.5, c.w), wear: b.y, metal: b.w } as unknown as Mixed;
}
/** Colour with worn paint and rust, before tint and dirt. */
export function mixedColour(k: Mixed, family: Family): V3 {
  let c = vec3(materialColor).mul(k.colour) as unknown as V3;
  if (family !== 'solid') { const worn = smoothstep(0.42, 0.7, noise(uv().mul(0.9) as unknown as V2).b.mul(0.35).add(noise(uv().div(2.3) as unknown as V2).a.mul(0.4)).add(k.height.mul(0.3))); c = mix(c, vec3(0.07).mul(k.colour), worn.mul(0.75).mul(k.marked)) as unknown as V3; }
  if (family === 'solid') { const p = vec2(positionWorld.x.add(positionWorld.z), positionWorld.y), spots = smoothstep(0.7, 0.86, noise(p.mul(vec2(0.9, 0.4)) as unknown as V2).a.mul(0.6).add(noise(p.mul(3.1) as unknown as V2).b.mul(0.4))).mul(k.wear); c = mix(c, vec3(0.17, 0.075, 0.035), spots) as unknown as V3; }
  return c.min(0.92) as unknown as V3;
}

class MixedColour extends NodeBase {
  static get type(): string { return 'CityMixedColour'; }
  constructor() { super('vec3'); }
  override setup(builder: NodeBuilder): Node { const m = builder.material as unknown as MixedMaterial; return mixedColour(m.parts(builder).look, m.family) as unknown as Node; }
}
class MixedMetal extends NodeBase {
  static get type(): string { return 'CityMixedMetal'; }
  constructor() { super('float'); }
  override setup(builder: NodeBuilder): Node { return (builder.material as unknown as MixedMaterial).parts(builder).look.metal as unknown as Node; }
}
interface Made { look: Mixed; surface: (typeof SURFACES)[string]; puddle: F; damp: F; flat: V3 }
/** The joined surfaces in the lit world of src/render: same rain, puddles, baked maps and ambient light as its own street materials. */
export class MixedMaterial extends StreetMaterial {
  static override get type(): string { return 'CityMixedMaterial'; }
  family: Family = 'solid'; scans: Scans | null = null; private readonly made = new WeakMap<object, Made>();
  override customProgramCacheKey(): string { return `${super.customProgramCacheKey()}|${this.family}`; }
  override copy(source: Material): this { super.copy(source); const o = source as MixedMaterial; this.family = o.family; this.scans = o.scans; return this; }
  override parts(builder: NodeBuilder): Made {
    const old = this.made.get(builder); if (old) return old; const look = mixedLook(this.scans!, this.family), open = (attribute('aWear', 'vec4') as unknown as V4).w, shelter = this.baked?.read().rain, damp = U.wet.mul(shelter ? open.min(smoothstep(0.08, 0.5, shelter)) : open).toVar() as unknown as F; let puddle = float(0) as unknown as F;
    if (this.family !== 'solid') {
      const p = positionWorld.xz, low = noise(p.div(vec2(11.7, 17.9)) as unknown as V2).r.mul(0.62).add(noise(p.div(4.3) as unknown as V2).a.mul(0.38)), flat = smoothstep(0.985, 0.999, normalWorldGeometry.y), line = mix(float(0.12), float(0.47), damp);
      puddle = smoothstep(line.add(0.05), line.sub(0.07), low.add(look.height.sub(0.5).mul(0.13))).mul(smoothstep(0.25, 0.7, damp)).mul(mix(float(0.25), float(1), flat)).mul(look.ground).toVar() as unknown as F;
    }
    const surface = this.family === 'floor' ? SURFACES.asphalt : SURFACES.concrete, m: Made = { look, surface, puddle, damp, flat: normalWorldGeometry as unknown as V3 }; this.made.set(builder, m); return m;
  }
}
/** A new material for one family. source is the port's white plaster; without src/render its plain copy gets the same surface. */
export function mixedMaterial(source: MeshStandardNodeMaterial, family: Family, scans: Scans): MeshStandardNodeMaterial {
  if (source instanceof StreetMaterial) {
    // StreetMaterial adds (its own roughness - 0.88, or - 0.85 on ground); the table already holds that sum.
    const m = new MixedMaterial({ color: new Color(0xffffff), roughness: family === 'floor' ? 0.85 : 0.88, metalness: 0 }); m.family = family; m.scans = scans; m.surface = 'concrete'; m.colorNode = new MixedColour() as unknown as V3; if (family !== 'floor') m.metalnessNode = new MixedMetal() as unknown as F; return m;
  }
  const m = source.clone(), k = mixedLook(scans, family); m.color.set(0xffffff); m.colorNode = mixedColour(k, family).mul(k.ao.mul(0.5).add(0.5)) as unknown as V3; m.roughnessNode = k.rough.clamp(0.06, 1) as unknown as F; m.normalNode = normalMap(vec3(k.bend.mul(0.5).add(0.5), 1) as never) as never; if (family !== 'floor') m.metalnessNode = k.metal; return m;
}
