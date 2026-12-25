/**
 * Surfaces of the hospital, rink and sports ground. Two families read the same surface description:
 * - lit: outdoor faces under the sun and sky of the renderer, plus baked sky visibility and baked lamp light for the night;
 * - baked: indoor faces that carry all their light in a light map and reflect a picture of the room taken in Blender.
 * Geometry comes from assets-src/medice/kit.py: uv in metres, uv1 light map, colour = square root of the tint with wear in alpha.
 */
import { DoubleSide, LinearFilter, MeshStandardNodeMaterial, NodeMaterial, NoColorSpace, RepeatWrapping, Vector3, Vector4 } from 'three/webgpu';
import type { Material, Texture } from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cos, dot, exp, float, floor, fract, fwidth, hash, length, max, min, mix, mx_noise_float, normalMap, normalView, normalWorld, normalWorldGeometry,
  positionWorld, pmremTexture, reflect, sin, smoothstep, sqrt, step, texture, toneMappingExposure, transformDirection, uniform, uniformArray, uv, vec2, vec3, vec4, cameraViewMatrix, sign, time,
} from 'three/tsl';

/** three's node types reject most mixed operators, so node expressions in this file are untyped. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any;
export const SCANS = ['concrete', 'plaster', 'wood', 'floor', 'asphalt', 'rubber', 'track', 'carpet', 'snow', 'paving', 'metal'] as const;
export type Scan = (typeof SCANS)[number];
export interface ScanInfo { metres: number; mean: [number, number, number]; rough: number }

interface Look {
  scan?: Scan; /** metres of one tile, when the scan's own size does not suit */ metres?: number;
  /** 0..1 share of the scan's colour variation */ detail?: number; bump?: number;
  rough: number; /** share of the scan's roughness variation */ roughVar?: number;
  f0?: number; metal?: number;
  /** width, height, half gap, shift of every second row; metres and shares */ joint?: [number, number, number, number]; /** per panel tint change */ panel?: number;
  profile?: 'slat' | 'seam' | 'ribbed' | 'tactile' | 'foil' | 'ceiling'; /** soiling where the geometry marks it */ wear?: number;
}
const LOOKS: Record<string, Look> = {
  stone: { scan: 'concrete', detail: 0.55, bump: 0.35, rough: 0.72, roughVar: 0.5, wear: 0.8, panel: 0.05, joint: [1.2, 0.6, 0.003, 0] },
  stoneTile: { scan: 'concrete', detail: 0.6, bump: 0.35, rough: 0.7, roughVar: 0.5, wear: 0.85, panel: 0.1, joint: [1.2, 0.62, 0.004, 0] },
  panelWhite: { scan: 'concrete', detail: 0.18, bump: 0.1, rough: 0.45, roughVar: 0.3, wear: 0.6, panel: 0.03, joint: [1.5, 0.9, 0.006, 0] },
  terracotta: { scan: 'plaster', detail: 0.35, bump: 0.3, rough: 0.78, roughVar: 0.4, wear: 0.6, panel: 0.12, joint: [1.2, 0.4, 0.005, 0.5] },
  beigePanel: { scan: 'concrete', detail: 0.5, bump: 0.3, rough: 0.8, roughVar: 0.4, wear: 0.9, panel: 0.06, joint: [3.6, 1.7, 0.008, 0] },
  concrete: { scan: 'concrete', detail: 0.95, bump: 0.6, rough: 0.82, roughVar: 0.8, wear: 1 },
  plaster: { scan: 'plaster', detail: 0.14, bump: 0.3, rough: 0.82, roughVar: 0.4, wear: 0.6 },
  epoxy: { scan: 'floor', detail: 0.45, bump: 0.25, rough: 0.42, roughVar: 1, wear: 0.75 },
  wood: { scan: 'wood', detail: 0.95, bump: 0.6, rough: 0.5, roughVar: 0.4, wear: 0.45 },
  metalPaint: { scan: 'metal', detail: 0.05, bump: 0.08, rough: 0.42, roughVar: 0.4, wear: 0.4, f0: 0.05 },
  steel: { scan: 'metal', detail: 0.1, bump: 0.08, rough: 0.3, roughVar: 0.4, metal: 1, wear: 0.2 },
  alu: { scan: 'metal', detail: 0.1, bump: 0.05, rough: 0.38, roughVar: 0.3, f0: 0.08, wear: 0.4 },
  paint: { scan: 'plaster', detail: 0.06, bump: 0.08, rough: 0.5, roughVar: 0.3, wear: 0.3 },
  kick: { scan: 'plaster', detail: 0.3, bump: 0.25, rough: 0.45, roughVar: 0.5, wear: 1 },
  rubber: { scan: 'floor', detail: 0.4, bump: 0.3, rough: 0.8, roughVar: 0.3, wear: 0.3 },
  rubberFloor: { scan: 'rubber', detail: 0.7, bump: 0.7, rough: 0.8, roughVar: 0.6, wear: 0.4, joint: [1, 1, 0.0015, 0], panel: 0.05 },
  terrazzo: { scan: 'floor', detail: 0.5, bump: 0.08, rough: 0.2, roughVar: 0.8, wear: 0.3, joint: [0.8, 0.8, 0.0015, 0], panel: 0.03 },
  carpet: { scan: 'carpet', detail: 0.9, bump: 1, rough: 0.95, wear: 0.4 },
  asphalt: { scan: 'asphalt', detail: 0.9, bump: 0.9, rough: 0.88, roughVar: 0.6, wear: 0.7 },
  pave: { scan: 'paving', detail: 0.6, bump: 0.6, rough: 0.82, roughVar: 0.5, wear: 0.7, joint: [0.6, 0.6, 0.003, 0], panel: 0.08 },
  track: { scan: 'rubber', detail: 0.8, bump: 0.8, rough: 0.9, wear: 0.3 },
  seam: { scan: 'metal', detail: 0.16, bump: 0.12, rough: 0.46, roughVar: 0.4, f0: 0.3, metal: 0.35, wear: 0.65, profile: 'seam', joint: [0.45, 60, 0.001, 0], panel: 0.05 },
  ribbed: { scan: 'metal', detail: 0.25, bump: 0.1, rough: 0.5, roughVar: 0.4, wear: 0.8, profile: 'ribbed' },
  roofing: { scan: 'concrete', detail: 0.9, bump: 0.6, rough: 0.9, wear: 0.9 },
  foil: { scan: 'metal', detail: 0.06, bump: 0.1, rough: 0.34, roughVar: 0.4, metal: 0.8, f0: 0.6, wear: 0.3, profile: 'foil' },
  ceilPanel: { scan: 'plaster', detail: 0.06, bump: 0.2, rough: 0.9, wear: 0.4, joint: [0.6, 0.6, 0.004, 0], panel: 0.03, profile: 'ceiling' },
  tactile: { scan: 'plaster', detail: 0.4, bump: 0.3, rough: 0.6, wear: 0.8, profile: 'tactile', joint: [0.3, 0.3, 0.002, 0], panel: 0.08 },
  slat: { scan: 'wood', detail: 0.5, bump: 0.3, rough: 0.55, roughVar: 0.4, wear: 0.6, profile: 'slat' },
  turf: { scan: 'carpet', metres: 1.7, detail: 0.9, bump: 1, rough: 0.95, wear: 0.4 },
  snow: { scan: 'snow', detail: 0.6, bump: 1, rough: 0.8 },
  reflector: { rough: 0.25, metal: 0.6, f0: 0.7 },
};
const GLASS = new Set(['glass', 'roomGlass', 'shopGlass', 'curtainGlass', 'darkGlass', 'clear', 'plexi']);
export const isGlass = (m: string): boolean => GLASS.has(m);

export interface Probe { map: Texture; /** frame of the room */ axis: Vector3; origin: Vector3; centre: Vector3; min: Vector3; max: Vector3 }
export interface SiteTextures { light: Texture | null; ao: Texture | null; night: Texture | null; probe: Probe | null; /** local x axis in the world */ axis: Vector3; origin: Vector3 }
const RANGE = 4;

/** Shared inputs that change every frame. */
export const frame = {
  night: uniform(0), wet: uniform(0),
  /** Bodies that darken the floor under them: position and radius. */ bodies: Array.from({ length: 16 }, () => new Vector4(0, -999, 0, 0.3)),
};
const bodyNodes = uniformArray(frame.bodies, 'vec4') as N;

export class Library {
  readonly #tex: ReadonlyMap<string, Texture>; readonly #info: Record<string, ScanInfo>;
  constructor(tex: ReadonlyMap<string, Texture>, info: Record<string, ScanInfo>) {
    this.#tex = tex; this.#info = info;
    for (const t of tex.values()) { t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; }
  }
  tex(name: string): Texture { const t = this.#tex.get(name); if (!t) throw new Error(`medice texture ${name} is missing`); return t; }

  surface(name: string): { albedo: N; rough: N; normal: N; f0: N; metal: N } {
    const look = LOOKS[name]; if (!look) throw new Error(`medice geometry asks for unknown material "${name}"`);
    const p = uv() as N, c = attribute('color', 'vec4') as N, tint = c.rgb.mul(c.rgb), marked = c.a, w = positionWorld as N;
    let albedo: N = tint, rough: N = float(look.rough), slope: N = vec2(0);
    if (look.scan) {
      const i = this.#info[look.scan]!, size = look.metres ?? i.metres, q = p.div(size), far = p.div(size * 5.3).add(0.37);
      const mean = vec3(...i.mean), a = (texture(this.tex(look.scan + '_c'), q) as N).rgb.div(mean), b = (texture(this.tex(look.scan + '_c'), far) as N).rgb.div(mean), n = texture(this.tex(look.scan + '_n'), q) as N;
      albedo = albedo.mul(mix(vec3(1), a.mul(mix(vec3(1), b, 0.6)), look.detail ?? 1)).toVar();
      slope = n.xy.mul(2).sub(1).mul(look.bump ?? 1);
      rough = rough.add(n.z.sub(i.rough).mul(look.roughVar ?? 0));
    }
    if (look.joint) {
      const [jw, jh, gap, shift] = look.joint, row = floor(p.y.div(jh)) as N, g = vec2(p.x.div(jw).add(row.mod(2).mul(shift)), p.y.div(jh)) as N, f = fract(g), d = min(f, float(1).sub(f)).mul(vec2(jw, jh)), px = fwidth(p) as N;
      const line = max(float(1).sub(smoothstep(gap, px.x.mul(1.2).add(gap * 1.6), d.x)).mul(min(float(1), float(gap * 3).div(px.x))), float(1).sub(smoothstep(gap, px.y.mul(1.2).add(gap * 1.6), d.y)).mul(min(float(1), float(gap * 3).div(px.y)))) as N;
      const id = floor(g) as N, r = hash(id.x.mul(17.3).add(id.y.mul(311.7)).add(1000));
      albedo = albedo.mul((r as N).sub(0.5).mul(2 * (look.panel ?? 0)).add(1)).mul(line.mul(0.62).oneMinus());
      rough = rough.add((r as N).sub(0.5).mul(0.1)).add(line.mul(0.2));
      if (look.panel) slope = slope.add(vec2(hash(id.x.mul(7.1).add(id.y.mul(91.7)).add(77)), hash(id.x.mul(51.3).add(id.y.mul(3.7)).add(913))).sub(0.5).mul(0.012) as N);
    }
    const bump = (across: N, period: number, width: number, height: number): N => { const f = fract(across.div(period)).sub(0.5).mul(period), fade = smoothstep(width * 1.6, width * 0.35, fwidth(across)); return (sign(f) as N).negate().mul(smoothstep(width, width * 0.4, abs(f))).mul(smoothstep(0, width * 0.3, abs(f))).mul(height / width).mul(fade); };
    if (look.profile === 'seam') slope = slope.add(vec2(bump(p.x.add(0.225), 0.45, 0.022, 0.03), 0));
    if (look.profile === 'slat') { const f = fract(p.y.div(0.16)) as N, near = smoothstep(0.09, 0.02, fwidth(p.y)), gap = smoothstep(0.3, 0.24, f); albedo = albedo.mul(mix(float(0.74), mix(float(1), float(0.12), gap), near)); slope = slope.add(vec2(0, smoothstep(0.9, 1, f).sub(smoothstep(0.38, 0.3, f)).mul(0.5).mul(near))); }
    if (look.profile === 'ribbed') { const a = p.x.mul((2 * Math.PI) / 0.25), fade = min(float(1), float(0.12).div(fwidth(p.x).add(1e-5))); slope = slope.add(vec2(cos(a).mul(0.35).mul(fade), 0)); albedo = albedo.mul(sin(a).mul(0.06).mul(fade).add(1)); }
    if (look.profile === 'foil') { const a = p.x.mul((2 * Math.PI) / 0.2), fade = min(float(1), float(0.1).div(fwidth(p.x).add(1e-5))), k = mx_noise_float(vec3(p.mul(4.5), 0)) as N; slope = slope.add(vec2(cos(a).mul(0.3).mul(fade).add(k.mul(0.18)), (mx_noise_float(vec3(p.mul(5.1), 9)) as N).mul(0.2))); }
    if (look.profile === 'tactile') { const q = fract(p.div(0.06)).sub(0.5).mul(0.06), r = length(q) as N, near = smoothstep(0.012, 0.004, fwidth(p.x)); slope = slope.add(q.div(max(r, 1e-4)).mul(smoothstep(0.018, 0.014, r)).mul(smoothstep(0.006, 0.012, r)).mul(0.9).mul(near)); albedo = albedo.mul(smoothstep(0.022, 0.014, r).mul(0.18).mul(near).add(0.92)); }
    if (look.profile === 'ceiling') { const q = fract(p.div(0.02)).sub(0.5), near = smoothstep(0.01, 0.002, fwidth(p.x)); albedo = albedo.mul(smoothstep(0.22, 0.12, length(q)).mul(0.35).mul(near).oneMinus()); }
    if (look.wear) {
      // Dirt gathers in noisy patches, stronger where the geometry marks it, and runs down walls in thin streaks.
      const patchy = (mx_noise_float(w.mul(0.55)) as N).mul(0.5).add((mx_noise_float(w.mul(1.7)) as N).mul(0.22)).add(0.5), fine = (mx_noise_float(w.mul(5.3)) as N).mul(0.5).add(0.5), run = (mx_noise_float(vec3(w.x.mul(7), w.y.mul(0.35), w.z.mul(7))) as N).mul(0.5).add(0.5), upright = float(1).sub(smoothstep(0.3, 0.7, abs(normalWorldGeometry.y)));
      const dirt = smoothstep(0.62, 1.3, marked.mul(0.75).add(patchy.mul(0.5)).add(fine.mul(0.06))).mul(0.5).add(run.pow(3).mul(marked.mul(marked)).mul(upright).mul(0.55)).mul(look.wear) as N;
      albedo = mix(albedo, albedo.mul(vec3(0.4, 0.35, 0.29)), dirt.clamp(0, 0.8)); rough = mix(rough, float(0.92), dirt.mul(0.7));
    }
    const s = slope.toVar(), normal = normalMap(vec3(s.x, s.y, sqrt(max(float(0.05), float(1).sub(dot(s, s))))).normalize().mul(0.5).add(0.5) as N);
    return { albedo, rough: rough.clamp(0.04, 1), normal, f0: float(look.f0 ?? 0.04), metal: float(look.metal ?? 0) };
  }

  // ---- indoor

  /** Light arriving at an indoor face, before the surface colour. */
  lightOf(site: SiteTextures): N {
    if (!site.light) throw new Error('an indoor face has no light map');
    const e = (texture(site.light, uv(1)) as N).rgb;
    return e.mul(e).mul(RANGE);
  }
  /** Reflection of the room in a world direction, corrected for the position in the room. */
  room(site: SiteTextures, dir: N, rough: N): N {
    const p = site.probe; if (!p) throw new Error('an indoor face has no room picture');
    const ax = vec3(p.axis.x, 0, p.axis.z), az = vec3(-p.axis.z, 0, p.axis.x), toLocal = (v: N): N => vec3(dot(v, ax), v.y, dot(v, az));
    const at = toLocal((positionWorld as N).sub(vec3(p.origin.x, p.origin.y, p.origin.z))), d = toLocal(dir).toVar(), safe = d.add(vec3(1e-5)), hit = max(vec3(p.min.x, p.min.y, p.min.z).sub(at).div(safe), vec3(p.max.x, p.max.y, p.max.z).sub(at).div(safe)) as N;
    const t = max(float(0), min(min(hit.x, hit.y), hit.z)), q = at.add(d.mul(t)).sub(vec3(p.centre.x, p.centre.y, p.centre.z));
    return pmremTexture(p.map, normalizeNode(q), rough);
  }
  shadows(): N {
    const p = positionWorld as N; let k: N = float(1);
    for (let i = 0; i < frame.bodies.length; i++) { const b = bodyNodes.element(i) as N, d = p.sub(b.xyz), flat = dot(d.xz, d.xz).div(b.w.mul(b.w)), high = abs(d.y); k = k.mul(exp(flat.negate()).mul(0.62).mul(exp(high.mul(-2.2))).oneMinus()); }
    return mix(float(1), k, smoothstep(0.5, 0.9, (normalWorldGeometry as N).y));
  }
  /** Share of a reflected ray that passes the bodies in the room. They count as upright capsules. */
  figures(dir: N, rough: N): N {
    const p = positionWorld as N, flat = max(float(1e-4), dot(dir.xz, dir.xz)) as N; let k: N = float(1);
    for (let i = 0; i < frame.bodies.length; i++) {
      const b = bodyNodes.element(i) as N, d = b.xz.sub(p.xz) as N, t = dot(d, dir.xz).div(flat) as N, side = length(dir.xz.mul(t).sub(d)), h = p.y.add(dir.y.mul(t)).sub(b.y), w = b.w.mul(0.62).add(rough.mul(t.max(0)).mul(0.5));
      k = k.mul(smoothstep(w, w.mul(0.45), side).mul(smoothstep(1.85, 1.6, h)).mul(step(0, t)).mul(0.82).oneMinus());
    }
    return k;
  }
  baked(name: string, site: SiteTextures, haze: ((c: N) => N) | null): Material {
    const m = new NodeMaterial(); m.name = `medice baked ${name}`; m.fog = false;
    const finish = (c: N): N => (haze ? haze(c) : c).div(toneMappingExposure);
    const v = (positionWorld as N).sub(cameraPosition).normalize();
    if (name === 'lamp' || name === 'lampHall') { const c = attribute('color', 'vec4') as N; m.colorNode = finish(c.rgb.mul(c.rgb).mul(name === 'lamp' ? 5 : 14)); return m; }
    if (name === 'sign' || name === 'signLit') { const t = (texture(this.tex('signs_c'), uv()) as N).rgb; m.side = DoubleSide; m.colorNode = finish(name === 'sign' ? t.mul(this.lightOf(site)) : t.mul(1.1)); return m; }
    if (name === 'net') { return this.#net(m, finish, vec3(0.5)); }
    if (name === 'clear' || name === 'plexi' || name === 'darkGlass') {
      const facing = abs(dot(normalWorld, v)) as N, f = float(0.04).add(float(0.96).mul(float(1).sub(facing).pow(5))), c = this.room(site, reflect(v, (normalWorld as N).mul(sign(dot(normalWorld, v)).negate())), float(0.06));
      if (name === 'darkGlass') { m.colorNode = finish(vec3(0.012, 0.015, 0.018).add(c.mul(f.add(0.03)))); return m; }
      m.side = DoubleSide; m.transparent = true; m.depthWrite = false;
      // Plexiglass of a rink is hazy: hand prints, puck smears and wiping marks.
      const q = uv() as N, smear = name === 'plexi' ? smoothstep(0.35, 0.8, (mx_noise_float(vec3(q.x.mul(2.3), q.y.mul(1.1), 3)) as N).mul(0.5).add((mx_noise_float(vec3(q.x.mul(13), q.y.mul(9), 5)) as N).mul(0.35)).add(0.4)).mul(0.085).add(smoothstep(0.25, 0, q.y).mul(0.05)) : float(0.012);
      const body = smear.add(name === 'plexi' ? 0.02 : 0.01), alpha = body.add(f).clamp(0, 1);
      m.premultipliedAlpha = false; m.colorNode = finish(vec3(0.75, 0.85, 0.86).mul(body).add(c.mul(f)).div(alpha)); m.opacityNode = alpha;
      return m;
    }
    const s = this.surface(name === 'board' ? 'paint' : name); let albedo = s.albedo, rough = s.rough, dent: N = null;
    if (name === 'board') { const q = uv() as N, a = (texture(this.tex('boardwear_c'), vec2(q.x.div(9.76), q.y.div(1.22))) as N).rgb, b = (texture(this.tex('boardwear_c'), vec2(q.x.div(-23.1).add(0.31), q.y.div(1.22))) as N).rgb; albedo = albedo.mul(a).mul(mix(vec3(1), b, 0.6)); rough = mix(float(0.32), float(0.6), a.x.oneMinus()); dent = this.#dents(q); }
    const n = transformDirection(dent ? normalMap(dent) : s.normal, (cameraViewMatrix as N).transpose()) as N;
    // The light map has no direction. Most lamps hang above, so relief is shaded as if the light came from there.
    const relief = dot(n.sub(normalWorldGeometry), vec3(0.25, 0.9, 0.2)).mul(0.9).add(1).clamp(0.4, 1.6), light = this.lightOf(site).mul(relief).mul(this.shadows()), f = mix(vec3(s.f0), albedo, s.metal), facing = max(float(0.02), dot(n, v).negate());
    const fres = f.add(max(vec3(float(1).sub(rough)), f).sub(f).mul(float(1).sub(facing).pow(5))) as N, seen = this.room(site, reflect(v, n), rough), shade = min(vec3(1), light.mul(0.8).add(0.12)) as N;
    m.colorNode = finish(albedo.mul(light).mul(s.metal.oneMinus()).add(seen.mul(fres).mul(shade).mul(mix(float(1), float(0.55), rough))));
    return m;
  }
  /** Bowls left by pucks and shoulders, one candidate per 0.9 m of board. Packed tangent normal. */
  #dents(q: N): N {
    const cell = floor(q.x.div(0.9)) as N, r = (k: number): N => hash(cell.mul(3.17).add(k).add(4000)) as N, size = r(3).mul(0.09).add(0.05), c = vec2(cell.add(r(1).mul(0.6).add(0.2)).mul(0.9), r(2).mul(0.5).add(0.32)), d = q.sub(c).div(size) as N, l = length(d) as N, deep = step(0.45, r(4)).mul(0.55);
    const slope = d.mul(smoothstep(1, 0.55, l)).mul(deep); return vec3(slope.x, slope.y, 1).normalize().mul(0.5).add(0.5);
  }
  #net(m: NodeMaterial, finish: (c: N) => N, colour: N): Material {
    const q: N = (uv() as N).div(0.045), px = fwidth(q) as N, g: N = abs(fract(q).sub(0.5)), line = max(smoothstep(px.x.add(0.05).negate().add(0.5), 0.5, g.x), smoothstep(px.y.add(0.05).negate().add(0.5), 0.5, g.y)) as N, far = smoothstep(0.25, 0.8, max(px.x, px.y) as N) as N;
    m.side = DoubleSide; m.transparent = true; m.depthWrite = false; m.colorNode = finish(colour); m.opacityNode = mix(line.mul(0.85), float(0.12), far); return m;
  }

  // ---- outdoor

  lit(name: string, site: SiteTextures): Material {
    const m = new MeshStandardNodeMaterial(); m.name = `medice lit ${name}`;
    const col = attribute('color', 'vec4') as N, tint = col.rgb.mul(col.rgb), ao = site.ao ? (texture(site.ao, uv(1)) as N).r : float(1), lamps = site.night ? (texture(site.night, uv(1)) as N).rgb : vec3(0), glow = lamps.mul(lamps).mul(RANGE).mul(frame.night);
    if (site.ao) m.aoNode = ao;
    if (name === 'lamp' || name === 'lampNight') { m.colorNode = tint.mul(0.8); m.emissiveNode = tint.mul(name === 'lamp' ? mix(float(1.4), float(6), frame.night) : frame.night.mul(6)); return m; }
    if (name === 'sign' || name === 'signLit') { const t = (texture(this.tex('signs_c'), uv()) as N).rgb; m.colorNode = t; m.roughnessNode = float(0.5); m.emissiveNode = t.mul(glow.add(name === 'signLit' ? frame.night.mul(1.1) : 0)); return m; }
    if (name === 'net') { this.#net(m, (c) => c, vec3(0.2)); return m; }
    if (name === 'film') { m.colorNode = tint; m.roughnessNode = float(0.22); m.emissiveNode = tint.mul(frame.night).mul(0.42).mul((mx_noise_float((positionWorld as N).mul(0.35)) as N).mul(0.35).add(0.8)); return m; }
    if (name === 'clear' || name === 'plexi') { m.colorNode = vec3(0.3, 0.36, 0.37); m.roughnessNode = float(0.05); m.transparent = true; m.depthWrite = false; m.side = DoubleSide; const f = float(1).sub(abs(dot(normalView, vec3(0, 0, 1)) as N)).pow(4); m.opacityNode = mix(float(0.14), float(0.85), f); return m; }
    if (name === 'glass') { m.colorNode = tint.mul(0.16); m.roughnessNode = float(0.08); m.emissiveNode = tint.mul(frame.night).mul(0.35); return m; }
    if (GLASS.has(name)) return this.#window(m, name, tint, ao);
    const s = this.surface(name), top = smoothstep(0.6, 0.95, normalWorldGeometry.y), wet = frame.wet.mul(mix(float(0.45), float(1), top)).mul(ao);
    m.colorNode = s.albedo.mul(mix(float(1), float(0.6), wet)); m.roughnessNode = mix(s.rough, float(0.16), wet.mul(0.85)); m.metalnessNode = s.metal; m.normalNode = s.normal; m.emissiveNode = s.albedo.mul(glow);
    return m;
  }
  /** Lightweight distant shader for merged far LOD buckets (>250 m from camera). */
  farLit(bucket: 'opaque' | 'glass' | 'lamp' | 'sign'): Material {
    const m = new MeshStandardNodeMaterial(); m.name = `medice far ${bucket}`;
    const col = attribute('color', 'vec4') as N, tint = col.rgb.mul(col.rgb);
    if (bucket === 'lamp') { m.colorNode = tint.mul(0.8); m.emissiveNode = tint.mul(mix(float(1.4), float(5.5), frame.night)); return m; }
    if (bucket === 'sign') { const t = (texture(this.tex('signs_c'), uv()) as N).rgb; m.colorNode = t; m.roughnessNode = float(0.5); m.emissiveNode = t.mul(frame.night.mul(0.85)); return m; }
    if (bucket === 'glass') {
      const p = positionWorld as N, cell = floor(vec2(p.x.add(p.z).div(3.6), p.y.div(3.8))), lit = step(float(0.52), hash(cell.x.mul(37.7).add(cell.y.mul(113.3)).add(5000)));
      m.colorNode = tint.mul(0.12); m.roughnessNode = float(0.08); m.metalnessNode = float(0);
      m.emissiveNode = vec3(1, 0.88, 0.7).mul(lit).mul(frame.night).mul(0.42);
      return m;
    }
    const top = smoothstep(0.6, 0.95, normalWorldGeometry.y), wet = frame.wet.mul(mix(float(0.4), float(0.9), top));
    m.colorNode = tint.mul(mix(float(1), float(0.65), wet)); m.roughnessNode = mix(float(0.76), float(0.22), wet.mul(0.8)); m.metalnessNode = float(0.04);
    return m;
  }
  /** Window with a room behind it. Every room has its own depth, blind, ceiling lamp and occupants' habits. */
  #window(m: MeshStandardNodeMaterial, name: string, tint: N, ao: N): Material {
    const shop = name === 'shopGlass', curtain = name === 'curtainGlass', [rw, rh, rd] = shop ? [5.75, 3.6, 4.2] : curtain ? [3.0, 4.2, 5.0] : [3.6, 3.9, 4.5];
    const p = uv() as N, up = vec3(0, 1, 0), nn = normalWorldGeometry as N, tx = vec3(nn.z, 0, nn.x.negate()).normalize() as N, v = (positionWorld as N).sub(cameraPosition).normalize(), d = vec3(dot(v, tx), dot(v, up), max(float(0.03), dot(v, nn).negate())) as N;
    const cell = floor(p.div(vec2(rw, rh))) as N, q = fract(p.div(vec2(rw, rh))).mul(vec2(rw, rh)) as N, seed = cell.x.mul(37.7).add(cell.y.mul(113.3)).add(5000), r1 = hash(seed) as N, r2 = hash(seed.add(1.7)) as N, r3 = hash(seed.add(9.1)) as N;
    const sx = d.x.abs().max(1e-4), sy = d.y.abs().max(1e-4), tX = mix(q.x, float(rw).sub(q.x), step(0, d.x)).div(sx), tY = mix(q.y, float(rh).sub(q.y), step(0, d.y)).div(sy), tZ = float(rd).div(d.z), t = min(min(tX, tY), tZ) as N, h = vec3(q, 0).add(d.mul(t)) as N;
    const back = step(tZ, min(tX, tY)), side = step(tX, min(tY, tZ)).mul(back.oneMinus()), ceil = float(1).sub(back).mul(side.oneMinus()).mul(step(0, d.y)), wall = mix(vec3(0.62, 0.6, 0.55), vec3(0.5, 0.57, 0.6), r2);
    const furniture = back.mul(step(h.y, r3.mul(0.7).add(0.7))).mul(step(0.3, fract(h.x.div(1.3).add(r1)))), lampStrip = ceil.mul(step(fract(h.x.div(1.8)).sub(0.5).abs(), 0.16)).mul(step(h.z.sub(rd * 0.45).abs(), 1.1));
    const depthShade = exp(h.z.mul(-0.16)), base = mix(mix(wall, wall.mul(0.72), side), vec3(0.72), ceil).mul(mix(float(1), float(0.42), furniture)).mul(back.oneMinus().mul(side.oneMinus()).mul(step(d.y, 0)).mul(0.5).oneMinus());
    const on = shop ? float(1) : step(r1, curtain ? 0.62 : 0.5), warm = mix(vec3(1, 0.86, 0.66), vec3(0.88, 0.95, 1), step(0.35, r2)), daylight = depthShade.mul(0.2).mul(frame.night.oneMinus()), indoor = on.mul(mix(float(0.16), float(0.95), frame.night));
    let seen: N = base.mul(warm).mul(indoor.add(daylight)).add(warm.mul(lampStrip).mul(on).mul(mix(float(1.2), float(2.6), frame.night)));
    // Roller blinds, lowered to a height of their own.
    const drop = shop ? float(0) : step(0.45, r3).mul(r2).mul(rh * 0.75), blind = step(float(rh).sub(drop), q.y), slat = fract(q.y.div(0.06)).mul(0.12).add(0.9);
    seen = mix(seen, vec3(0.66, 0.64, 0.58).mul(slat).mul(frame.night.oneMinus().mul(0.3).add(on.mul(frame.night).mul(0.34)).add(0.012)), blind);
    m.colorNode = tint.mul(0.035); m.roughnessNode = float(0.045).add((mx_noise_float(vec3(p.mul(0.8), 2)) as N).mul(0.02)); m.metalnessNode = float(0);
    // Panes never sit perfectly flat; the small tilt breaks up long reflections.
    const pane = floor(p.div(vec2(curtain ? 1.5 : 1.2, 1.4))) as N, wob = vec2(hash(pane.x.mul(13.1).add(pane.y.mul(71.3)).add(300)), hash(pane.x.mul(5.3).add(pane.y.mul(37.9)).add(900))).sub(0.5).mul(0.014) as N;
    m.normalNode = normalMap(vec3(wob.x, wob.y, 1).normalize().mul(0.5).add(0.5) as N);
    const f = float(0.06).add(float(0.94).mul(float(1).sub(d.z).pow(5))); m.emissiveNode = seen.mul(f.oneMinus()).mul(mix(vec3(1), vec3(0.78, 0.9, 0.92), 0.7)).mul(0.9);
    m.envMapIntensity = 1; void ao;
    return m;
  }
}
const normalizeNode = (v: N): N => v.normalize();
/** Light maps are read without mip levels, otherwise neighbouring islands bleed into each other. */
export function asLightMap(t: Texture): Texture { t.colorSpace = NoColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = LinearFilter; t.anisotropy = 1; t.needsUpdate = true; return t; }
export const clock = time as N;
export { vec4 };
