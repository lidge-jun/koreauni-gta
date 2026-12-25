/**
 * Surfaces of the lane. Everything made with the kit shares one picture sheet, one sheet of fine structure and one material:
 * color = square root of the tint with soft shade in alpha, _surface = roughness, metalness, glow, pattern. Rooms also bring _light, their stored light.
 */
import { DoubleSide, MeshBasicNodeMaterial, MeshStandardNodeMaterial, NoColorSpace, RepeatWrapping, SRGBColorSpace } from 'three/webgpu';
import type { MeshStandardMaterial, Texture } from 'three/webgpu';
import { attribute, cameraPosition, float, materialColor, materialRoughness, max, mix, mx_noise_float, normalGeometry, normalWorld, normalWorldGeometry, positionGeometry, positionWorld, smoothstep, step, texture, uniform, uv, vec3, vec4 } from 'three/tsl';
import type { AssetPort } from '../../contracts/assets.ts';
import type { EnvironmentPort } from '../../contracts/environment.ts';
import { LIGHT_RANGE } from './generated/looks.ts';

/** three's node types reject most mixed operators, so node expressions in this file are untyped, as in places/chamsari_life. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type Made = MeshStandardNodeMaterial | MeshBasicNodeMaterial;
/** Brightness of lit faces by day and after dark. */
const DAY = 0.16, NIGHT = 2.2;
/** Metres that one picture of the fine structure covers, by pattern: wood, metal, cloth, stone, leaf. */
const SPAN = [0.9, 0.7, 0.22, 0.38, 0.5] as const;

export function createMaterials(assets: AssetPort) {
  const night = uniform(0), wet = uniform(0), day = uniform(1), made = new Set<Made>(); let sheet: Texture | null = null, fine: Texture | null = null;
  const keep = <T extends Made>(m: T, name: string): T => { m.name = 'anam_front_district/' + name; made.add(m); return m; };
  /** Colour before light, roughness, metalness and glow of a kit surface. shift: place of the look in the sheet. */
  const look = (shift: N | null): { albedo: N; rough: N; metal: N; glow: N; shade: N } => {
    const c = attribute('color', 'vec4') as N, s = (attribute('_surface', 'vec4') as N).mul(255), code = s.w.add(0.5).floor(), vary = step(15.5, code), pattern = code.sub(vary.mul(16)), is = (k: number): N => step(k - 0.5, pattern).mul(step(pattern, k + 0.5));
    const picture = (texture(sheet!, shift ? (uv() as N).add(shift.mul(vary)) : (uv() as N)) as N).rgb;
    // The structure is laid on from the side a face looks to. Its scale and colour channel follow the pattern.
    const p = positionGeometry as N, n = (normalGeometry as N).abs(), side = mix(mix(p.xy, p.zy, step(n.z, n.x)), p.xz, step(max(n.x, n.z), n.y)), scale = SPAN.reduce((sum: N, m, k) => sum.add(is(k + 1).mul(1 / m)), is(0) as N);
    const t = (texture(fine!, side.mul(scale)) as N).rgb, grain = is(1).mul(t.x.sub(0.55).mul(0.75)).add(is(2).mul(t.y.sub(0.6).mul(0.32))).add(is(3).mul(t.z.sub(0.5).mul(0.24))).add(is(4).mul(t.y.sub(0.6).mul(0.62))).add(is(5).mul(t.y.sub(0.6).mul(0.4)));
    return { albedo: c.rgb.mul(c.rgb).mul(picture).mul(grain.add(1)), rough: s.x.div(255).sub(grain.mul(0.35)).clamp(0.04, 1), metal: s.y.div(255), glow: s.z.div(255), shade: c.a };
  };
  const slant = (power: number): N => { const v = (cameraPosition as N).sub(positionWorld).normalize(); return float(1).sub((normalWorldGeometry as N).dot(v).abs().clamp(0, 1)).pow(power); };
  return {
    async load(): Promise<void> {
      const [a, b] = await Promise.all([assets.load<Texture>('anam_front_district.sheet'), assets.load<Texture>('anam_front_district.structure')]);
      a.colorSpace = SRGBColorSpace; a.anisotropy = 8; b.colorSpace = NoColorSpace; b.wrapS = b.wrapT = RepeatWrapping; b.anisotropy = 4; a.needsUpdate = b.needsUpdate = true; sheet = a; fine = b;
    },
    /** All street things of the kit. */
    street(): MeshStandardNodeMaterial {
      const m = keep(new MeshStandardNodeMaterial(), 'street'), q = look(attribute('aShift', 'vec2')), soak = wet.mul(smoothstep(-0.2, 0.8, (normalWorldGeometry as N).y).mul(0.7).add(0.3)) as N;
      m.colorNode = vec4(q.albedo.mul(mix(float(1), float(0.74), soak.mul(q.metal.oneMinus()))), 1) as never; m.roughnessNode = mix(q.rough, float(0.2), soak.mul(0.75)) as never; m.metalnessNode = q.metal.mul(0.85) as never; m.aoNode = q.shade as never;
      m.emissiveNode = q.albedo.mul(q.glow).mul(mix(float(DAY), float(NIGHT), night)) as never; return m;
    },
    /** Panes of shelters and booths. */
    pane(): MeshStandardNodeMaterial {
      const m = keep(new MeshStandardNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, roughness: 0.06, metalness: 0 }), 'pane'); m.colorNode = vec4(0.10, 0.125, 0.125, 1) as never; m.opacityNode = slant(4).mul(0.5).add(0.13) as never; return m;
    },
    /** A model that came with its own pictures, in the weather of the game. */
    scan(from: MeshStandardMaterial): MeshStandardNodeMaterial {
      const m = keep(new MeshStandardNodeMaterial({ color: from.color, roughness: from.roughness, metalness: from.metalness }), 'scan ' + from.name), share = wet.mul(smoothstep(-0.2, 0.8, (normalWorldGeometry as N).y).mul(0.7).add(0.3)) as N;
      m.map = from.map; m.normalMap = from.normalMap; m.normalScale.copy(from.normalScale); m.roughnessMap = from.roughnessMap; m.metalnessMap = from.metalnessMap; m.aoMap = from.aoMap; for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 8;
      // Bright, coloured parts of the picture are its lamps and lettering.
      const c = materialColor as N, peak = max(max(c.r, c.g), c.b) as N; m.colorNode = c.mul(mix(float(1), float(0.8), share)); m.roughnessNode = mix(materialRoughness as N, float(0.22), share.mul(0.75)); m.emissiveNode = c.mul(smoothstep(0.55, 0.95, peak)).mul(night).mul(0.55); return m;
    },
    /** Rooms. Their light is stored in the corners: lamps in colour, and how much sky comes in. The lights of the scene do not reach them. */
    room(): MeshBasicNodeMaterial {
      const m = keep(new MeshBasicNodeMaterial(), 'room'), q = look(null), l = attribute('_light', 'vec4') as N, light = l.rgb.mul(l.rgb).mul(LIGHT_RANGE).add(vec3(0.86, 0.95, 1.06).mul(l.a.mul(l.a)).mul(day.mul(2.1).add(0.03))).add(0.012) as N, gloss = q.rough.oneMinus().pow(2) as N;
      const body = q.albedo.mul(light).mul(mix(float(1), float(0.55), q.metal)).mul(q.shade.mul(0.45).add(0.55)), sheen = light.mul(slant(5).mul(0.75).add(0.05)).mul(gloss), steel = q.albedo.mul(light).mul(q.metal).mul(((normalWorld as N).y.mul(0.5).add(0.6) as N).add((mx_noise_float((positionWorld as N).mul(3)) as N).mul(0.25)));
      m.colorNode = vec4(body.add(sheen).add(steel).add(q.albedo.mul(q.glow).mul(1.9)), 1) as never; return m;
    },
    /** Clear glass of the shop fronts, seen from both sides. */
    glazing(): MeshBasicNodeMaterial {
      const m = keep(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }), 'glazing'); m.colorNode = vec4(mix(vec3(0.03, 0.03, 0.04), vec3(0.26, 0.31, 0.33), day), 1) as never; m.opacityNode = slant(4).mul(0.42).add(0.05) as never; return m;
    },
    /** Poured concrete under upright things. */
    concrete(): MeshStandardNodeMaterial {
      const m = keep(new MeshStandardNodeMaterial({ metalness: 0 }), 'concrete'), p = positionWorld as N; m.colorNode = vec3(0.36, 0.35, 0.33).mul((mx_noise_float(p.mul(30)) as N).mul(0.1).add((mx_noise_float(p.mul(2.3)) as N).mul(0.14)).add(1)).mul(mix(float(1), float(0.62), wet)); m.roughnessNode = mix(float(0.92), float(0.45), wet); return m;
    },
    update(e: EnvironmentPort): void { night.value = e.night; wet.value = e.wetness; day.value = Math.min(1, Math.max(0, (e.sunDirection.y + 0.1) / 0.45)) * (1 - 0.45 * e.rain); },
    drop(m: Made): void { made.delete(m); m.dispose(); },
    dispose(): void { for (const m of made) m.dispose(); made.clear(); if (sheet) { sheet.dispose(); assets.release('anam_front_district.sheet'); } if (fine) { fine.dispose(); assets.release('anam_front_district.structure'); } sheet = fine = null; },
  };
}
export type DistrictMaterials = ReturnType<typeof createMaterials>;
