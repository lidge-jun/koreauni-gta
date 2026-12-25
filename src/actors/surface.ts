import { MeshStandardNodeMaterial, NoColorSpace, PhysicalLightingModel } from 'three/webgpu';
import type { DataArrayTexture, Node, Texture } from 'three/webgpu';
import { Fn, cameraViewMatrix, reflect, diffuseColor, max, specularColor, specularColorBlended, specularF90, faceDirection, float, int, mix, normalView, normalViewGeometry, positionView, positionViewDirection, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { Fabric, TILE_M } from './fabrics.ts';

type F = Node<'float'>; type V3 = Node<'vec3'>;
/** What a piece of a person is made of. */
export const Kind = { Cloth: 0, Hair: 1, Held: 2, Skin: 3, Eye: 4, Lash: 5 } as const;
export const bodyWet = uniform(0);
/** Brightness of the sky or the street as an eye mirrors it. */
export const eyeGlint = uniform(1);
/** Added to the number of a fabric when the garment is a quilted down coat. */
export const QUILTED = 8;
/** Height of one quilted chamber, metres. */
const CHAMBER = 0.088;
/** Everything the surface of a body needs to know, as shader values. */
export interface Wear { readonly colour: Texture; readonly surface: Texture; readonly fabrics: DataArrayTexture; /** first and second dye, linear */ readonly tint: V3; readonly trim: V3; readonly kind: F; /** metres that one unit of the layout covers */ readonly scale: F; readonly fabric: F; /** normal map, cloth and soft light */ readonly fine: boolean; /** place on the body in its rest pose, metres; without it nothing is quilted */ readonly rest?: V3 }
interface DirectLight { lightDirection: V3; lightColor: V3; reflectedLight: { directDiffuse: { addAssign(n: unknown): void }; directSpecular: { addAssign(n: unknown): void } } }

/** Light goes a little way into skin, so its shadow side starts late and red. Hair shines in two bands across the strands. */
class BodyLighting extends PhysicalLightingModel {
  private readonly m: BodyMaterial;
  constructor(m: BodyMaterial) { super(); this.m = m; }
  override direct(input: never, builder: never): void {
    super.direct(input, builder); const { lightDirection: l, lightColor: c, reflectedLight: r } = input as DirectLight, { skin, hair, strand, fuzz } = this.m; if (!skin || !hair || !strand) return;
    const nl = normalView.dot(l as never), soft = (w: number): F => nl.add(w).div(1 + w).clamp().pow(1.35).sub(nl.clamp()).max(0) as unknown as F;
    // Loose fibres stand up from cloth and fur and catch the light where the surface turns away.
    if (fuzz) r.directSpecular.addAssign(diffuseColor.rgb.mul(0.8).add(0.02).mul(nl.add(0.35).div(1.35).clamp() as never).mul(c as never).mul(fuzz as never));
    r.directDiffuse.addAssign(vec3(soft(0.46) as never, soft(0.2) as never, soft(0.13) as never).mul(diffuseColor.rgb).mul(c as never).mul(skin.mul(1 / Math.PI) as never));
    const h = (l as unknown as { add(n: unknown): { normalize(): V3 } }).add(positionViewDirection).normalize(), band = (shift: number, power: number): F => { const t = strand.add(normalViewGeometry.mul(shift)).normalize(), d = t.dot(h as never); return float(1).sub(d.mul(d)).max(0).sqrt().pow(power) as unknown as F; };
    r.directSpecular.addAssign(vec3(band(-0.10, 110).mul(0.030) as never).add(diffuseColor.rgb.mul(band(0.14, 26).mul(0.42) as never)).mul(c as never).mul(nl.add(0.25).div(1.25).clamp() as never).mul(hair as never));
  }
}
export class BodyMaterial extends MeshStandardNodeMaterial {
  /** Share of the usual mirror reflection: cloth and hair scatter most of it. */ gloss: F | null = null; skin: F | null = null; hair: F | null = null; strand: V3 | null = null; /** share of light caught by loose fibres */ fuzz: F | null = null;
  override setupSpecular(): void { super.setupSpecular(); const g = this.gloss; if (g) for (const n of [specularColor, specularColorBlended, specularF90]) (n as unknown as { mulAssign(v: unknown): void }).mulAssign(g); }
  override setupLightingModel(): PhysicalLightingModel { return this.skin ? new BodyLighting(this) : new PhysicalLightingModel(); }
}

/** Where the surface turns away from the eye. One node for all lamps, so it is worked out once. */
export const rim = Fn(() => { const k = normalView.dot(positionViewDirection).clamp().oneMinus().toVar(); return k.mul(k).mul(k); })() as unknown as F;
/** Fills in colour, roughness, normal and shade of a body. Returns the alpha of the picture, for cutting out hair. */
export function dressMaterial(m: BodyMaterial, w: Wear): { alpha: F; cut: Node<'bool'> } {
  const at = uv(), t = texture(w.colour, at), is = (k: number): Node<'bool'> => w.kind.sub(k).abs().lessThan(0.5) as unknown as Node<'bool'>, held = is(Kind.Held), skin = is(Kind.Skin), eye = is(Kind.Eye), hair = is(Kind.Hair), cut = hair.or(is(Kind.Lash) as never) as unknown as Node<'bool'>, bare = skin.or(eye as never), rgb = t.rgb.mul(2);
  w.surface.colorSpace = NoColorSpace;
  // Held things carry no picture: uv.x 1 is a lit screen, 0.5 and above metal, 0 cloth.
  const thing = at.x.greaterThan(0.9).select(vec3(0.02), at.x.greaterThan(0.4).select(vec3(0.08), w.tint.mul(at.x.greaterThan(0.1).select(0.55, 1) as never))), wet = float(1).sub(bodyWet.mul(bare.select(0, 0.38)));
  let cloth = rgb.mul(cut.select(w.tint as never, mix(w.trim, w.tint, t.a) as never) as never), rough: F;
  // A down coat: chambers one above the other, along the arms as well as down the body, with a dark seam between them.
  const quilted = w.fabric.greaterThan(QUILTED - 0.5), arm = w.rest ? w.rest.x.abs().sub(0.19).max(0) : null, chamber = w.rest && arm ? (w.rest.y.negate().add(arm.mul(0.9)).div(CHAMBER).fract().mul(Math.PI).sin().abs() as unknown as F) : null;
  if (chamber) cloth = cloth.mul(quilted.select(chamber.smoothstep(0, 0.5).mul(0.42).add(0.60), 1) as never);
  if (w.fine) {
    const s = texture(w.surface, at), fabric = quilted.select(Fabric.Nylon, w.fabric) as unknown as F, leather = fabric.greaterThan(Fabric.Varsity - 0.5), layer = skin.select(Fabric.Leather, leather.select(t.a.lessThan(0.5).select(Fabric.Leather, Fabric.Wool), fabric) as never), d = texture(w.fabrics as never, at.mul(vec2(2, 1)).mul(w.scale.div(TILE_M) as never)).depth(int(layer.add(0.5) as never) as never), lean = d.xy.sub(0.5).mul(skin.select(0.55, 2) as never), hide = layer.sub(Fabric.Leather).abs().lessThan(0.5).or(layer.sub(Fabric.Nylon).abs().lessThan(0.5) as never), fold = s.w.mul(0.42).add(0.58);
    // Folds stay darker inside, strands of hair have depth between them.
    cloth = cloth.mul(cut.select(t.g.smoothstep(0.12, 0.58).mul(0.55).add(0.55), d.z.mul(2)) as never).mul(fold as never); rough = s.z.add(d.w.sub(0.5).mul(0.5)).clamp(0.05, 1) as unknown as F;
    // The directions of the layout on the surface, from how both change between neighbouring pixels.
    const frame = Fn(() => {
      const px = positionView.dFdx(), py = positionView.dFdy(), ux = at.dFdx(), uy = at.dFdy(), n = normalViewGeometry.normalize().toVar(), a = py.cross(n).toVar(), b = n.cross(px).toVar(), T = a.mul(ux.x).add(b.mul(uy.x)).toVar(), B = a.mul(ux.y).add(b.mul(uy.y)).toVar(), k = T.dot(T).max(B.dot(B)).max(1e-20).inverseSqrt().toVar();
      const lie = s.xy.mul(2).sub(1).add(lean).toVar(), up = float(1).sub(lie.dot(lie).min(0.9)).sqrt(), side = cut.select(1, faceDirection);
      const flat = T.mul(k).mul(lie.x).sub(B.mul(k).mul(lie.y)).add(n.mul(up)).toVar();
      if (chamber) { const h = chamber.sqrt().mul(0.016).toVar(), det = px.dot(a).toVar(); flat.subAssign(quilted.select(a.mul(h.dFdx()).add(b.mul(h.dFdy())).mul(det.sign()).div(det.abs().max(1e-12)).clamp(-1.6, 1.6), vec3(0)) as never); }
      return flat.mul(side as never).normalize();
    })();
    m.normalNode = cut.or(held as never).select(normalViewGeometry.mul(held.select(faceDirection, 1) as never), frame as never) as never;
    // Hair falls along the head. This direction comes from the soft normals and not from single strips, whose edges would show in the shine;
    // light and dark strands move the band a little.
    m.strand = Fn(() => { const n = normalViewGeometry.normalize(), down = cameraViewMatrix.mul(vec4(0, -1, 0, 0)).xyz; return down.sub(n.mul(n.dot(down))).add(n.mul(t.r.sub(0.45).mul(0.55))).normalize(); })() as unknown as V3;
    m.gloss = skin.select(0.44, cut.select(hair.select(0.34, 0.12), eye.select(1, hide.select(s.z.smoothstep(0.75, 0.45).mul(0.5).add(0.5), 0.26) as never) as never) as never) as unknown as F; m.fuzz = held.or(bare).or(cut).or(hide as never).select(0, layer.sub(Fabric.Wool).abs().lessThan(0.5).select(0.5, 0.26) as never).mul(rim as never) as unknown as F; m.skin = skin.select(1, 0) as unknown as F; m.hair = hair.select(1, 0) as unknown as F; m.aoNode = held.select(1, s.w) as never;
  } else rough = bare.select(0.55, 0.82) as unknown as F;
  const body = skin.select(mix(w.trim.mul(0.55), rgb.mul(w.tint), t.a) as never, eye.select(rgb.mul(w.fine ? 0.92 : 1) as never, cloth as never) as never) as unknown as V3;
  m.colorNode = held.select(thing as never, body.mul(wet as never) as never) as never; m.metalnessNode = float(0);
  m.roughnessNode = held.select(at.x.greaterThan(0.9).select(0.16, 0.5), (cut.select(0.50, rough) as unknown as F).mul(float(1).sub(bodyWet.mul(0.25)) as never)) as never;
  const screen = held.and(at.x.greaterThan(0.9)).select(vec3(0.42, 0.55, 0.75).mul(1.4), vec3(0));
  // The bright window or piece of sky that every living eye mirrors, high and to one side.
  const spark = w.fine ? reflect(positionViewDirection.negate(), normalViewGeometry.normalize()).dot(vec3(-0.34, 0.42, 0.84).normalize()).max(0).pow(70).mul(eyeGlint) : null; m.emissiveNode = (spark ? screen.add(eye.select(vec3(0.95, 0.98, 1).mul(spark as never), vec3(0)) as never) : screen) as never; m.side = w.fine ? 2 : 0;
  // Smaller copies of the picture average strands with the gaps between them; the lost cover comes back with every step down.
  const size = vec2(4096, 2048), dx = at.dFdx().mul(size), dy = at.dFdy().mul(size), step = max(dx.dot(dx), dy.dot(dy)).max(1).log2().mul(0.5).min(6), a = t.a.mul(hair.select(step.mul(0.15).add(1), 1) as never) as unknown as F; w.colour.anisotropy = Math.max(w.colour.anisotropy, 4);
  return { alpha: a, cut };
}

/** Closing of the lids, 0 open to 1 shut: a short blink every few seconds, at times that differ from person to person. */
export function blinkAt(time: number, seed: number): number {
  const hash = (v: number): number => { const s = Math.sin(v * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); }, period = 2.4 + hash(seed) * 2.8, t = time + hash(seed + 3.3) * 60, n = Math.floor(t / period), x = t - n * period - hash(n + seed * 7.7) * (period - 0.4), step = (a: number, b: number, v: number): number => { const k = Math.max(0, Math.min(1, (v - a) / (b - a))); return k * k * (3 - 2 * k); }; return step(0, 0.07, x) * (1 - step(0.10, 0.25, x));
}
