/**
 * Adds what the city geometry carries (tint, dirt, water marks, stored lamp light) on top of the shared surfaces.
 * Opaque parts are drawn with the joined materials of mixed.ts; glass, signs, leaves and water keep one each.
 */
import { DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat, SRGBColorSpace, Vector4 } from 'three/webgpu';
import type { Material, MeshStandardNodeMaterial, Node, NodeBuilder, Texture } from 'three/webgpu';
import { attribute, cameraPosition, Fn, normalLocal, positionPrevious, cos, dFdx, dFdy, float, floor, fract, hash, length, log2, materialColor, materialEmissive, materialRoughness, max, mix, modelWorldMatrix, Loop, mx_noise_float, normalViewGeometry, positionLocal, positionWorld, sin, smoothstep, step, texture, uniform, uniformArray, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { AssetPort } from '../contracts/assets.ts';
import type { MaterialName, MaterialPort } from '../contracts/materials.ts';
import { MATERIAL_NAMES } from '../contracts/materials.ts';
import { room } from '../render/materials/facade.ts';
import { StreetMaterial } from '../render/materials/street.ts';
import { FAMILIES, NEUTRAL, STAND_IN } from './core/surface.ts';
import type { Family } from './core/surface.ts';
import { U } from '../render/uniforms.ts';
import { mixedMaterial } from './mixed.ts';
import type { Scans } from './mixed.ts';
import { groundDetail, lawnTone } from './ground/shade.ts';
import { paintFoliage, SHEET_HEIGHT, SHEET_WIDTH } from './props/foliage.ts';

/** Mean green of the stain scan, linear. */
const STAIN = 0.4959;
/** Size of the room behind one window, metres. Window coordinates count rooms: the whole part picks the room, the fraction is the place in it. */
const ROOM = [2.6, 2.7] as const;
/** Distance over which grass and fallen leaves fade, metres. */ export const COVER_NEAR = 17, COVER_FAR = 27;
type V4 = Node<'vec4'>; type V3 = Node<'vec3'>; type V1 = Node<'float'>;

/** A position that does not move from frame to frame. Without the second assignment the temporal passes would see it fly in from the origin. */
const still = (f: () => V3): V3 => Fn((_: never[], builder: NodeBuilder) => { const p = f().toVar(); if ((builder as unknown as { needsPreviousData(): boolean }).needsPreviousData()) positionPrevious.assign(p as never); return p; })() as unknown as V3;
/** Puts a shape where aPlace (x, y, z, turn) and aLook (size, colour) say. A turn of 8 or more also holds the slope of the ground, see tilted() in props/ground.ts. */
const atPlaces = (): V3 => still(() => {
  const place = attribute('aPlace', 'vec4') as V4, code = floor(place.w.div(8)).max(0), lies = step(0.5, code), yaw = place.w.sub(code.mul(8)), rise = vec2(floor(code.div(64)), code.mod(64)).sub(32).div(40).mul(lies), c = cos(yaw), s = sin(yaw), turn = (v: V3): V3 => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s))) as unknown as V3;
  normalLocal.assign(turn(normalLocal as unknown as V3) as never); const at = turn(positionLocal as unknown as V3).mul((attribute('aLook', 'vec4') as V4).x).toVar(); return at.add(vec3(0, at.xz.dot(rise), 0)).add(place.xyz) as unknown as V3;
});

/** Places of things inside the chunk meshes that were knocked over: x, z, radius and lowest height. Their corners are drawn below the ground, see src/places/world_impacts. */
export const CLEARED = { places: Array.from({ length: 32 }, () => new Vector4()), count: uniform(0, 'int') };
const standing = (): V3 => still(() => { const cleared = uniformArray(CLEARED.places, 'vec4') as unknown as { element(i: unknown): V4 }, p = vec3(positionLocal as unknown as V3).toVar(), w = modelWorldMatrix.mul(vec4(p, 1)).xyz.toVar(); Loop({ start: 0, end: CLEARED.count, type: 'int' } as never, ({ i }: { i: unknown }) => { const q = cleared.element(i); p.assign(mix(p, p.add(vec3(q.x, q.w.sub(3), q.y).sub(w)), step(length(w.xz.sub(q.xy)), q.z).mul(step(q.w, w.y)))); }); return p as unknown as V3; });
export class CityMaterials {
  /** 0 by day, 1 at night. */ readonly night = uniform(0);
  /** 0..1 water on surfaces that rain reaches. */ readonly wetness = uniform(0);
  private readonly port: MaterialPort; private readonly cache = new Map<string, Material>(); private stain: Texture | null = null; private scans: Scans | null = null;
  constructor(port: MaterialPort) { this.port = port; }

  async load(assets: AssetPort): Promise<void> {
    const [stain, albedo, detail] = await Promise.all([assets.load<Texture>('city.scan.stain.c'), assets.load<Texture>('env.scans.albedo.1k'), assets.load<Texture>('env.scans.detail.1k')]);
    for (const t of [stain, albedo, detail]) { t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; } stain.colorSpace = SRGBColorSpace; albedo.colorSpace = SRGBColorSpace; detail.colorSpace = NoColorSpace; this.stain = stain; this.scans = { albedo, detail };
  }
  private base(key: string): Material {
    if ((FAMILIES as readonly string[]).includes(key)) return mixedMaterial(this.port.variant('plaster', { colour: 0xffffff }) as MeshStandardNodeMaterial, key as Family, this.scans!);
    if (key === 'glassClear') return this.port.variant('glass', { transparent: true }); if (key === 'pane') return this.port.get('glass');
    const name = STAND_IN[key] ?? key; if (!(MATERIAL_NAMES as readonly string[]).includes(name)) throw new Error(`city geometry asks for unknown material "${key}"`);
    return NEUTRAL.has(name) ? this.port.variant(name as MaterialName, { colour: 0xffffff }) : this.port.get(name as MaterialName);
  }
  /** stored: vertices carry the light of shop lamps. placed: one shape drawn at many places, see props/instances.ts. */
  get(key: string, stored: boolean, placed = false): Material {
    const id = `${key}|${stored}|${placed}`, old = this.cache.get(id); if (old) return old;
    const source = this.base(key) as MeshStandardNodeMaterial, joined = (FAMILIES as readonly string[]).includes(key), m = joined ? source : source.clone(); m.name = `city ${key}`;
    const wear = attribute('aWear', 'vec4') as V4, tint = this.tint(placed && key === 'foliage', wear.y as unknown as V1), glassy = key === 'pane' || key === 'glassClear', p = positionWorld, look = (source.colorNode ?? materialColor) as V3, rough = (source.roughnessNode ?? materialRoughness) as V1;
    const stain = texture(this.stain!, (glassy ? uv() : p.xz.add(p.y.mul(vec2(0.31, 0.93)))).div(5.3)).g.div(STAIN), patchy = mx_noise_float(p.mul(1.7)).mul(0.5).add(0.5), fine = mx_noise_float(p.mul(vec3(9, 0.9, 9))).mul(0.5).add(0.5);
    const dirt = glassy ? wear.x.mul(0.1) : smoothstep(0.3, 1.15, wear.x.mul(0.8).add(patchy.mul(0.3)).add(stain.oneMinus().mul(0.5))).mul(0.6), run = glassy ? float(0) : wear.y.mul(smoothstep(0.42, 0.8, fine)).mul(key === 'floor' ? 0.12 : 0.5);
    const plain = look.mul(tint.rgb) as unknown as V3, base = key === 'floor' ? groundDetail(plain, p.xz as never, wear, tint.a as unknown as V1) : plain;
    const soiled = mix(base, base.mul(vec3(0.42, 0.37, 0.31)), dirt.add(run).clamp(0, 0.85)) as unknown as V3;
    const wet = this.wetness.mul(wear.w).mul(smoothstep(0.22, 0.72, patchy.mul(0.35).add(wear.y.mul(0.55)).add(this.wetness.mul(0.42)))) as unknown as V1;
    if (key === 'glassClear') m.opacityNode = float(0.14).add(wear.x.mul(0.08)); m.colorNode = glassy ? soiled : soiled.mul(mix(float(1), float(0.5), wet));
    if (!glassy && !(source instanceof StreetMaterial)) m.roughnessNode = mix(rough, float(0.07), wet.mul(0.93));
    if (key === 'pane' && source instanceof StreetMaterial) {
      const q = uv(), seed = hash(floor(q.x).mul(7.13).add(floor(q.y).mul(131.7))) as unknown as V1, lit = step(hash(seed.mul(13.7)), 0.5).mul(this.night) as unknown as V1; m.emissiveNode = room(q.mul(vec2(...ROOM)) as never, vec2(...ROOM) as never, seed as never, lit as never).mul(0.8) as unknown as V3;
    }
    if (placed) m.positionNode = atPlaces(); else if (['solid', 'town', 'roof'].includes(key)) m.positionNode = standing(); if (key === 'foliage' || key === 'cover') this.cutOut(m, tint, key === 'cover');
    if (stored) { const light = attribute('aLight', 'vec4') as V4; m.emissiveNode = ((source.emissiveNode ?? materialEmissive) as V3).add(soiled.mul(light.rgb).mul(mix(float(1.7), float(2.6), this.night))); }
    this.cache.set(id, m); return m;
  }
  /** Vertex colour, and for leaves the colour of each tree. Trunks keep their own. */
  private tint(leaves: boolean, trunk: V1): V4 { const t = attribute('aTint', 'vec4') as V4; return leaves ? vec4(t.rgb.mul(mix((attribute('aLook', 'vec4') as V4).yzw, vec3(1), trunk)), t.a) as unknown as V4 : t; }
  private sheet: DataTexture | null = null;
  private foliage(): DataTexture {
    if (this.sheet) return this.sheet; const g = new OffscreenCanvas(SHEET_WIDTH, SHEET_HEIGHT).getContext('2d', { willReadFrequently: true }); if (!g) throw new Error('no 2D canvas for the foliage sheet');
    const t = new DataTexture(paintFoliage(g), SHEET_WIDTH, SHEET_HEIGHT, RGBAFormat); t.colorSpace = SRGBColorSpace; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return this.sheet = t;
  }
  /** Leaves and blades cut out of the foliage sheet. Ground cover also takes its place from the instance and sinks away with distance. */
  private cutOut(m: MeshStandardNodeMaterial, tint: V4, cover: boolean): void {
    const t = texture(this.foliage(), uv()), d = uv().mul(vec2(SHEET_WIDTH, SHEET_HEIGHT)), mip = log2(max(length(dFdx(d)), length(dFdy(d))).max(1)).min(6), solid = t.a.mul(mip.mul(0.14).add(1));
    m.maskNode = solid.greaterThan(0.5) as never; m.roughnessNode = float(0.75) as unknown as V1; m.side = DoubleSide; m.normalNode = normalViewGeometry as unknown as V3; let colour = t.rgb.mul(tint.rgb).mul(1.15) as unknown as V3;
    if (cover) {
      const place = attribute('aPlace', 'vec4') as V4, turn = fract(place.w).mul(Math.PI * 2), size = floor(place.w).div(16), c = cos(turn), s = sin(turn), world = modelWorldMatrix.mul(vec4(place.xyz, 1)).xyz, grown = smoothstep(COVER_NEAR, COVER_FAR, length(world.xz.sub(cameraPosition.xz))).oneMinus().mul(size), q = positionLocal.mul(grown);
      m.positionNode = still(() => vec3(q.x.mul(c).add(q.z.mul(s)), q.y, q.z.mul(c).sub(q.x.mul(s))).add(place.xyz) as unknown as V3); const pick = hash(place.x.mul(37.1).add(place.z.mul(91.7)).add(9000)); colour = colour.mul(mix(vec3(0.8, 0.86, 0.8), vec3(1.16, 1.1, 0.95), pick)).mul(mix(vec3(1), lawnTone(world.xz as never), (attribute('aWear', 'vec4') as V4).y)) as unknown as V3;
    }
    // Both sides of a card take the light of the crown it belongs to, so its normal is not turned.
    // Leaves let part of the sunlight through, so the far side of a crown is never black.
    colour = colour.mul(mix(float(1), float(cover ? 0.5 : 0.72), this.wetness)) as unknown as V3; m.colorNode = colour; m.emissiveNode = colour.mul(U.sunColour as unknown as V3).mul(cover ? 0.03 : 0.055) as unknown as V3;
  }
  /** Printed and lit faces. The alpha of aTint says how strongly a face glows. */
  sign(sheet: Texture, placed = false): Material {
    const source = this.port.variant('signEmissive', { colour: 0xffffff }) as MeshStandardNodeMaterial, m = source.clone(), t = texture(sheet, uv()), tint = attribute('aTint', 'vec4') as V4, wear = attribute('aWear', 'vec4') as V4, c = t.rgb.mul(tint.rgb);
    m.name = 'city sign'; m.positionNode = placed ? atPlaces() : standing(); m.colorNode = c.mul(mix(float(0.92), float(0.55), wear.x.mul(0.6))); m.opacityNode = t.a; m.alphaTest = 0.45; m.emissiveNode = c.mul(tint.a).mul(mix(float(0.28), float(3.2), this.night)); return m;
  }
  dispose(): void { this.sheet?.dispose(); for (const m of this.cache.values()) m.dispose(); this.cache.clear(); }
}
