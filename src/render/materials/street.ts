import { AddEquation, CustomBlending, DataTexture, MeshStandardNodeMaterial, OneFactor, OneMinusSrcAlphaFactor } from 'three/webgpu';
import type { DataArrayTexture, Material, Node, NodeBuilder, Texture } from 'three/webgpu';
import { abs, attribute, cameraViewMatrix, clamp, cross, dFdx, dFdy, diffuseColor, dot, float, floor, Fn, fract, fwidth, hash, int, inverseSqrt, length, max, min, mix, normalView, normalWorldGeometry, normalize, positionView, positionWorld, roughness, sin, smoothstep, specularColor, specularColorBlended, specularF90, step, texture, uv, vec2, vec3, vec4 } from 'three/tsl';
import { SurfaceLight } from '../ambient.ts';
import { glassMirror } from '../screen.ts';
import { micro } from './micro.ts';
import type { Micro } from './micro.ts';
import type { Stored } from '../ambient.ts';
import { noiseTexture } from '../noise.ts';
import { U } from '../uniforms.ts';
import { blankArray } from './scans.ts';
import { StillObserver } from './still.ts';
import { SURFACES } from './surfaces.ts';
import type { Surface } from './surfaces.ts';

type F = Node<'float'>; type V2 = Node<'vec2'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
type Assignable = { assign(n: unknown): void; mulAssign(n: unknown): void };
const albedoMap = texture(blankArray([170, 170, 170, 128], true) as unknown as Texture), detailMap = texture(blankArray([128, 128, 230, 255], false) as unknown as Texture);
/** Replaces the plain stand-ins with the loaded scans. All street materials share these two pictures. */
export function setScans(albedo: DataArrayTexture | Texture, detail: DataArrayTexture | Texture): void { albedoMap.value = albedo as Texture; detailMap.value = detail as Texture; }
export const blankMap = (): Texture => { const t = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); t.needsUpdate = true; return t; };
let noiseTex: Texture | null = null;
export const noise = (at: V2): V4 => texture(noiseTex ??= noiseTexture(), at) as unknown as V4;

export interface Look { /** relative colour, mean 1 */ colour: V3; rough: F; /** OpenGL xy */ bend: V2; height: F; ao: F }
const turned = (p: V2): V2 => vec2(p.x.mul(0.8).sub(p.y.mul(0.6)), p.x.mul(0.6).add(p.y.mul(0.8))).mul(0.41).add(vec2(0.37, 0.71)) as unknown as V2;
/** Reads one surface scan. The colour is relative so that the caller sets the mean. */
export function readSurface(s: Surface, at: V2): Look {
  const p = at.div(s.size) as unknown as V2, a0 = albedoMap.sample(p).depth(int(s.layer) as never) as unknown as V4, d0 = detailMap.sample(p).depth(int(s.layer) as never) as unknown as V4, big = noise(at.div(vec2(17.3, 13.1)) as unknown as V2), mid = noise(at.div(3.7) as unknown as V2);
  let a = a0, bend = d0.xy.mul(2).sub(1) as unknown as V2, rough = d0.z as unknown as F;
  if (s.loose) {
    // The second reading takes over in patches, so no tile edge lines up for long.
    const k = smoothstep(0.38, 0.62, mid.g.mul(0.6).add(big.g.mul(0.4))), q = turned(p), a1 = albedoMap.sample(q).depth(int(s.layer) as never) as unknown as V4, d1 = detailMap.sample(q).depth(int(s.layer) as never) as unknown as V4;
    a = mix(a0, a1, k.mul(0.75)) as unknown as V4; bend = mix(bend, d1.xy.mul(2).sub(1), k.mul(0.6)) as unknown as V2; rough = mix(rough, d1.z, k.mul(0.75)) as unknown as F;
  }
  const macro = mix(vec3(0.84, 0.83, 0.82), vec3(1.14, 1.12, 1.09), big.r.mul(0.65).add(mid.r.mul(0.35)));
  const look: Look = { colour: mix(vec3(1), a.rgb.div(0.4), s.keep).mul(macro) as unknown as V3, rough: rough.add(s.rough) as unknown as F, bend: bend.mul(s.bump) as unknown as V2, height: a.a as unknown as F, ao: d0.w as unknown as F };
  return s.blocks ? laid(look, at, s.blocks) : look;
}
/** Cuts a surface into blocks: open joints, rounded edges, and blocks that differ in tone and tilt a little. */
function laid(k: Look, at: V2, [w, h]: readonly [number, number]): Look {
  const row = floor(at.y.div(h)), x = at.x.div(w).add(fract(row.mul(0.5))), col = floor(x), fx = fract(x).mul(w), fy = fract(at.y.div(h)).mul(h), l = fx, r = float(w).sub(fx), d = fy, u = float(h).sub(fy), edge = min(min(l, r), min(d, u)), px = max(fwidth(at.x), fwidth(at.y));
  // Joints blur into the block colour once they are thinner than a pixel.
  const near = smoothstep(0.012, 0.004, px), joint = smoothstep(float(0.0035).add(px), 0.0015, edge).mul(mix(float(0.3), float(1), near)), pick = hash(col.mul(57.3).add(row.mul(113.7))), pick2 = hash(col.mul(17.9).sub(row.mul(71.3))), rim = smoothstep(0.011, 0.003, edge).mul(joint.oneMinus()).mul(near);
  const side = vec2(step(l, edge).negate().add(step(r, edge)), step(d, edge).negate().add(step(u, edge))), tilt = vec2(pick.sub(0.5), pick2.sub(0.5)).mul(0.035);
  return { colour: k.colour.mul(mix(float(0.84), float(1.13), pick)).mul(mix(float(1), float(0.36), joint)) as unknown as V3, rough: k.rough.add(joint.mul(0.1)) as unknown as F, bend: k.bend.mul(joint.oneMinus()).add(side.mul(rim).mul(0.45)).add(tilt) as unknown as V2, height: k.height.mul(0.6).add(pick.mul(0.25)).sub(joint.mul(0.6)).add(0.1) as unknown as F, ao: k.ao.mul(joint.mul(0.5).oneMinus()) as unknown as F };
}
/** Expanding rings from drops, as a slope. */
const rings = Fn(([p, t]: [V2, F]) => {
  const c = floor(p), f = fract(p).sub(0.5), q = fract(vec3(c.x, c.y, c.x).mul(vec3(0.1031, 0.103, 0.0973))).toVar(); q.addAssign(dot(q, q.yzx.add(33.33)));
  const r = fract(vec2(q.x, q.x).add(q.yz).mul(vec2(q.z, q.y))), d = f.sub(r.sub(0.5).mul(0.6)), l = length(d).max(1e-3), ph = fract(t.add(r.x.mul(7.3))), x = l.sub(ph.mul(0.3));
  const e = smoothstep(0, 0.05, abs(x)).oneMinus().mul(ph.oneMinus().pow(2)).mul(step(0.35, r.y)); return d.div(l).mul(sin(x.mul(90))).mul(e);
}) as unknown as (p: V2, t: F) => V2;

/** Fine names the city layer gives its own copies of the shared materials. */
const CITY = 'city ';
/** Cards of leaves and grass: no scan, and next to no gloss. Their normals lean out of the crown, away from many viewers, which would otherwise read as a mirror seen edge-on. */
const CARDS: ReadonlySet<string> = new Set(['foliage', 'cover']);
/** Lit faces show less than they give off, as in a photo: the street gets their full light and the print keeps its colour. */
const FACE = 0.62;
interface Built { look: Look; surface: Surface; puddle: F; damp: F; flat: V3 }
/** Baked light of one mesh: see src/render/baked.ts. */
export interface BakedInputs { key: string; read(): Stored }

/** Standard material whose surface comes from the shared scans and whose ambient light comes from the volumes or baked maps. */
export class StreetMaterial extends MeshStandardNodeMaterial {
  static override get type(): string { return 'StreetMaterial'; }
  /** key of SURFACES, or null for plain materials such as glass and signs */ surface: string | null = null;
  baked: BakedInputs | null = null;
  /** clear glass: colour is what sticks to the pane, reflections are added in full */ pane = false;
  private readonly built = new WeakMap<object, Built>(); private readonly grains = new WeakMap<object, Micro>();

  private get fine(): string { return this.name.startsWith(CITY) ? this.name.slice(CITY.length) : ''; }
  get surfaceKey(): string | null { const fine = this.fine; if (CARDS.has(fine)) return null; return this.surface && fine in SURFACES ? fine : this.surface; }
  override customProgramCacheKey(): string { return super.customProgramCacheKey() + (this.surfaceKey ?? '-') + (this.baked?.key ?? '') + this.pane + (CARDS.has(this.fine) ? 'card' : '') + (this.fine === 'sign' ? 'face' : ''); }
  override copy(source: Material): this { super.copy(source as MeshStandardNodeMaterial); const o = source as StreetMaterial; this.surface = o.surface; this.baked = o.baked; this.pane = o.pane; return this; }
  asPane(): this { this.pane = true; this.transparent = true; this.depthWrite = false; this.blending = CustomBlending; this.blendEquation = AddEquation; this.blendSrc = OneFactor; this.blendDst = OneMinusSrcAlphaFactor; return this; }

  override setupObserver(builder: NodeBuilder): StillObserver { return new StillObserver(builder); }
  /** Everything one pixel of this surface needs, made once per shader. */
  parts(builder: NodeBuilder): Built | null {
    const key = this.surfaceKey; if (!key) return null; const old = this.built.get(builder); if (old) return old;
    const surface = SURFACES[key], raw = readSurface(surface, uv() as unknown as V2), look: Look = { colour: raw.colour.toVar(), rough: raw.rough.toVar(), bend: raw.bend.toVar(), height: raw.height.toVar(), ao: raw.ao.toVar() } as unknown as Look;
    const has = (builder.geometry as unknown as { hasAttribute(n: string): boolean }).hasAttribute('aWear'), open = has ? (attribute('aWear', 'vec4') as unknown as V4).w : smoothstep(0.2, 0.8, normalWorldGeometry.y), shelter = this.baked?.read().rain, damp = U.wet.mul(shelter ? open.min(smoothstep(0.08, 0.5, shelter)) : open).toVar() as unknown as F;
    let puddle = float(0) as unknown as F;
    if (surface.ground) {
      // Water fills the low places first. The scan's own height breaks the edge, so stones stick out before they drown.
      const p = positionWorld.xz, low = noise(p.div(vec2(11.7, 17.9)) as unknown as V2).r.mul(0.62).add(noise(p.div(4.3) as unknown as V2).a.mul(0.38)), flat = smoothstep(0.985, 0.999, normalWorldGeometry.y);
      const line = mix(float(0.12), float(0.47), damp); puddle = smoothstep(line.add(0.05), line.sub(0.07), low.add(look.height.sub(0.5).mul(0.13))).mul(smoothstep(0.25, 0.7, damp)).mul(mix(float(0.25), float(1), flat)).toVar() as unknown as F;
    }
    const made: Built = { look, surface, puddle, damp, flat: normalWorldGeometry as unknown as V3 }; this.built.set(builder, made); return made;
  }
  /** Grain that shows within a few steps, made once per shader. */
  private grain(builder: NodeBuilder, b: Built): Micro { let g = this.grains.get(builder); if (!g) this.grains.set(builder, g = micro(b.look.height, b.surface.ground, (b.look as Look & { metal?: F }).metal ?? null, b.puddle)); return g; }
  /** The renderer passes the builder although the typings leave it out. */
  override setupNormal(builder?: NodeBuilder): Node {
    const b = this.parts(builder!); if (!b) return super.setupNormal();
    const film = b.puddle.oneMinus().mul(mix(float(1), float(b.surface.ground ? 0.5 : 0.8), b.damp)), g = b.look.bend.add(this.grain(builder!, b).bend).mul(film);
    const f = frame(); let n = normalize(f.n.add(f.t.mul(g.x)).add(f.b.mul(g.y))) as unknown as V3;
    if (b.surface.ground) {
      const p = positionWorld.xz, near = smoothstep(4, 16, positionView.z.negate()).oneMinus(), r = rings(p.mul(6.5) as unknown as V2, U.time.mul(1.4) as unknown as F).add(rings(p.mul(10.3).add(4.1) as unknown as V2, U.time.mul(1.9) as unknown as F)).mul(0.11).mul(U.rain).mul(near).mul(mix(float(0.12), float(1), b.puddle)).mul(b.damp);
      n = normalize(n.add((cameraViewMatrix.mul(vec4(r.x, 0, r.y, 0)) as unknown as V4).xyz)) as unknown as V3;
    }
    return n as unknown as Node;
  }
  override setupDiffuseColor(builder: NodeBuilder): void {
    super.setupDiffuseColor(builder); const b = this.parts(builder), c = diffuseColor as unknown as Assignable & V4;
    if (b) {
      // The city layer already darkens wet surfaces; plain users of the port get it here.
      const city = this.name.startsWith(CITY); (c.rgb as unknown as Assignable).mulAssign(mix(float(1), float(city ? 0.9 : 0.55), b.damp).mul(mix(float(1), float(0.72), b.puddle)).mul(this.grain(builder, b).tone));
    }
    if (this.pane) (c.rgb as unknown as Assignable).mulAssign(c.a);
  }
  override setupVariants(builder: NodeBuilder): void {
    super.setupVariants(builder); if (CARDS.has(this.fine)) { for (const k of [specularColor, specularColorBlended]) (k as unknown as Assignable).mulAssign(0.4); (specularF90 as unknown as Assignable).assign(0.03); }
    const b = this.parts(builder); if (!b) return;
    const dry = clamp(b.look.rough.add(float(this.roughness - (b.surface.ground ? 0.85 : 0.88))).add(this.grain(builder, b).rough), 0.06, 1), ground = b.surface.ground;
    // A film of water smooths stone to about 0.2; standing water is a mirror.
    const film = mix(dry, clamp(dry.mul(ground ? 0.3 : 0.5).add(b.look.height.oneMinus().mul(0.05)), 0.12, 1), b.damp); (roughness as unknown as Assignable).assign(mix(film, float(0.025), b.puddle));
    // Signs stay below their true brightness on screen, see FACE. The wet ground gives part of that back in its reflections.
    if (ground) for (const k of [specularColor, specularColorBlended]) (k as unknown as Assignable).mulAssign(mix(float(1), float(2), b.damp));
  }
  override setupLighting(builder: NodeBuilder): Node {
    const face = this.fine === 'sign' ? this.emissiveNode : null; if (!face) return super.setupLighting(builder) as unknown as Node;
    this.emissiveNode = (face as unknown as V3).mul(FACE) as unknown as typeof face; try { return super.setupLighting(builder) as unknown as Node; } finally { this.emissiveNode = face; }
  }
  override setupEnvironment(): null { return null; }
  override setupLightMap(builder: NodeBuilder): Node {
    const b = this.parts(builder), s = this.baked?.read() ?? { diffuse: null, occlusion: null }, cavity = b ? mix(b.look.ao, float(1), b.puddle) : null;
    return new SurfaceLight({ mirror: this.pane ? glassMirror(normalView as unknown as V3) : null, diffuse: s.diffuse && cavity ? (s.diffuse.mul(cavity) as unknown as V3) : s.diffuse, occlusion: s.occlusion && cavity ? (s.occlusion.mul(cavity) as unknown as F) : (s.occlusion ?? cavity) }) as unknown as Node;
  }
}
/** Tangent frame from screen derivatives, because the city stores no tangents. */
const frame = (): { t: V3; b: V3; n: V3 } => {
  const n = normalWorldGeometry.transformDirection(cameraViewMatrix), px = dFdx(positionView), py = dFdy(positionView), ux = dFdx(uv()), uy = dFdy(uv()), a = cross(py, n), c = cross(n, px);
  const t = a.mul(ux.x).add(c.mul(uy.x)), b = a.mul(ux.y).add(c.mul(uy.y)), k = inverseSqrt(max(max(dot(t, t), dot(b, b)), 1e-12)); return { t: t.mul(k), b: b.mul(k), n } as unknown as { t: V3; b: V3; n: V3 };
};
