import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import type { Material, MeshStandardMaterial } from 'three/webgpu';
import { cameraPosition, cameraWorldMatrix, exp, float, materialColor, materialRoughness, mix, mx_noise_float, normalMap, normalWorldGeometry, positionLocal, positionWorld, reflect, select, smoothstep, texture, toneMappingExposure, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { EnvironmentPort } from '../../contracts/environment.ts';
import type { RoomLight } from './generated/light.ts';

/** three's node types reject most mixed operators, so node expressions in this file are untyped, as in places/medice. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
export type Finish = 'stone' | 'lacquer' | 'cart';
/** Height of the string of bulbs below the canopy of a cart, metres. */
export const BULBS = 1.62;

/** Surfaces of the models. Their pictures come with the files; weather and lamp light are added here. */
export function createMaterials() {
  const night = uniform(0), wet = uniform(0), day = uniform(1), made = new Set<Material>();
  const damp = (m: MeshStandardNodeMaterial, dark: number, smooth: number): void => {
    const up = smoothstep(-0.2, 0.8, (normalWorldGeometry as N).y), share = wet.mul(up.mul(0.7).add(0.3)) as N;
    m.colorNode = (materialColor as N).mul(mix(float(1), float(dark), share)); m.roughnessNode = mix(materialRoughness as N, float(smooth), share.mul(0.8));
  };
  const keep = <M extends Material>(m: M, name: string): M => { m.name = 'tripo_heroes/' + name; made.add(m); return m; };
  return {
    /** The material of a file with its maps, in the weather of the game. */
    dress(from: MeshStandardMaterial, finish: Finish): MeshStandardNodeMaterial {
      const m = keep(new MeshStandardNodeMaterial({ color: from.color, roughness: from.roughness, metalness: from.metalness }), from.name + '/' + finish);
      m.map = from.map; m.normalMap = from.normalMap; m.normalScale.copy(from.normalScale); m.roughnessMap = from.roughnessMap; m.metalnessMap = from.metalnessMap; m.aoMap = from.aoMap;
      for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 8;
      if (finish === 'stone') damp(m, 0.62, 0.38); else if (finish === 'lacquer') damp(m, 0.9, 0.12); else damp(m, 0.78, 0.25);
      if (finish === 'cart') {
        // The bulbs hang under the canopy: what lies below them is lit from above, the cloth glows through. Only the height of the bulbs is bright, or the food loses its colour.
        const p = positionLocal as N, n = normalWorldGeometry as N, below = exp(p.y.sub(BULBS).abs().mul(-1.25)), faces = mix(n.y.mul(0.5).add(0.62), n.y.mul(-0.35).add(0.6), smoothstep(BULBS - 0.02, BULBS + 0.12, p.y)).clamp(0.12, 1.2);
        m.emissiveNode = (materialColor as N).mul(vec3(1, 0.66, 0.34)).mul(below).mul(faces).mul(night).mul(exp(p.y.sub(BULBS).mul(9).pow(2).mul(-1)).mul(1.2).add(0.5));
      }
      return m;
    },
    /** In a room of biz_inchon, whose faces show baked light and nothing else: the same light from six sides, and the lamps that shine back. */
    indoors(from: MeshStandardMaterial, light: RoomLight): MeshBasicNodeMaterial {
      const m = keep(new MeshBasicNodeMaterial(), from.name + '/room'), at = uv(); m.fog = false; for (const t of [from.map, from.normalMap, from.roughnessMap]) if (t) t.anisotropy = 8;
      const read = (t: MeshStandardMaterial['map']): N => (t ? texture(t, at) : vec4(1)), orm = read(from.roughnessMap).toVar(), albedo = read(from.map).rgb.toVar(), shade = from.aoMap ? read(from.aoMap).r : float(1), metal = from.metalnessMap ? orm.b : float(0), rough = (from.roughnessMap ? orm.g : float(0.6)).clamp(0.12, 1);
      const n = (from.normalMap ? (cameraWorldMatrix as N).mul(vec4(normalMap(read(from.normalMap), vec2(from.normalScale.x, from.normalScale.y) as N) as N, 0)).xyz : (normalWorldGeometry as N)).normalize().toVar(), v = (positionWorld as N).sub(cameraPosition).normalize().toVar(), r = reflect(v, n) as N, facing = n.dot(v).negate().clamp(0.02, 1) as N;
      const side = (k: number): N => { const [x, y, z] = light.lamp[k] as [number, number, number], d = light.day[k]!; return vec3(x, y, z).add(vec3(0.93, 0.98, 1.06).mul(d).mul(day)); };
      const around = (d: N): N => { const w = d.mul(d); return select(d.x.greaterThan(0), side(0), side(1)).mul(w.x).add(select(d.y.greaterThan(0), side(2), side(3)).mul(w.y)).add(select(d.z.greaterThan(0), side(4), side(5)).mul(w.z)); };
      const f0 = mix(vec3(0.04), albedo, metal), sheen = f0.add(f0.oneMinus().mul(facing.oneMinus().pow(5)).mul(rough.oneMinus())), a = rough.mul(rough), a2 = a.mul(a); let glints: N = vec3(0);
      for (const [x, y, z, cr, cg, cb] of light.lamps as readonly (readonly [number, number, number, number, number, number])[]) { const way = vec3(x, y, z).sub(positionWorld) as N, far = way.dot(way), l = way.div(far.sqrt()), h = l.sub(v).normalize(), k = n.dot(h).clamp(0, 1).pow(2).mul(a2.sub(1)).add(1); glints = glints.add(vec3(cr, cg, cb).mul(a2.div(k.mul(k).mul(4))).mul(n.dot(l).clamp(0, 1)).div(far.mul(Math.PI))); }
      m.colorNode = albedo.mul(metal.oneMinus()).mul(around(n)).add(around(r).mul(sheen)).mul(shade).add(glints.mul(sheen).min(vec3(4))).div(toneMappingExposure); return m;
    },
    /** Granite below the tiger. */
    granite(): MeshStandardNodeMaterial {
      const m = keep(new MeshStandardNodeMaterial({ metalness: 0 }), 'granite'), p = positionWorld as N, fine = mx_noise_float(p.mul(38)) as N, broad = mx_noise_float(p.mul(1.1)) as N;
      m.colorNode = vec3(0.4, 0.365, 0.315).mul(fine.mul(0.12).add(broad.mul(0.12)).add(1)).mul(mix(float(1), float(0.62), wet)); m.roughnessNode = mix(float(0.86), float(0.4), wet); return m;
    },
    /** Painted steel of the bench: grey with a trace of blue, as in the photographs. */
    bench(): MeshStandardNodeMaterial {
      const m = keep(new MeshStandardNodeMaterial({ metalness: 0 }), 'bench'), p = positionWorld as N, worn = smoothstep(0.35, 0.75, mx_noise_float(p.mul(9)) as N).mul(0.18);
      m.colorNode = vec3(0.3, 0.335, 0.365).mul(float(1).sub(worn)).mul(mix(float(1), float(0.72), wet)); m.roughnessNode = mix(float(0.55), float(0.2), wet); return m;
    },
    update(e: EnvironmentPort): void { night.value = e.night; wet.value = e.wetness; day.value = (1 - e.night) * (1 - 0.35 * e.rain); },
    drop(m: Material): void { made.delete(m); m.dispose(); },
    dispose(): void { for (const m of made) m.dispose(); made.clear(); },
  };
}
export type HeroMaterials = ReturnType<typeof createMaterials>;
