import { BufferAttribute, MeshStandardNodeMaterial } from 'three/webgpu';
import type { BufferGeometry, Matrix4, MeshStandardMaterial } from 'three/webgpu';
import { attribute, float, materialColor, materialRoughness, mix, mx_noise_float, normalWorldGeometry, positionWorld, smoothstep, uniform, vec3 } from 'three/tsl';
import type { EnvironmentPort } from '../../contracts/environment.ts';
import type { Glow } from './sites.ts';

/** three's node types reject most mixed operators, so node expressions in this file are untyped, as in places/medice. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
/** Brightness of a lit sign after dark, against the light of the street lamps. */
const LIT = 2.1;
/** Smallest share of a normal along the axis of a lit area that still counts as its face. */
const FACING = 0.6;

/** Marks the corners of a model that light up after dark. matrix brings packed corners back to metres. Every model gets the marks, so all of them share one shader. */
export function markGlow(g: BufferGeometry, matrix: Matrix4, areas: readonly Glow[]): void {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), out = new Uint8Array(p.count * 4), e = matrix.elements;
  if (areas.length) for (let i = 0; i < p.count; i++) {
    const a = p.getX(i), b = p.getY(i), c = p.getZ(i), at = [0, 1, 2].map((k) => e[k]! * a + e[4 + k]! * b + e[8 + k]! * c + e[12 + k]!) as [number, number, number], nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i), l = Math.hypot(nx, ny, nz) || 1; let most = 0;
    for (const q of areas) { if (at.some((v, k) => v < q.from[k as 0 | 1 | 2] || v > q.to[k as 0 | 1 | 2])) continue; if (q.axis && Math.abs(q.axis === 'z' ? nz : nx) / l < FACING) continue; most = Math.max(most, q.strength); }
    out[i * 4] = Math.round(most * 255);
  }
  g.setAttribute('aGlow', new BufferAttribute(out, 4, true));
}
/** Surfaces of the models. Their pictures come with the files; weather and light after dark are added here. */
export function createMaterials() {
  const night = uniform(0), wet = uniform(0), made = new Set<MeshStandardNodeMaterial>();
  return {
    /** The material of a file with its maps, in the weather of the game. */
    dress(from: MeshStandardMaterial): MeshStandardNodeMaterial {
      const m = new MeshStandardNodeMaterial({ color: from.color, roughness: from.roughness, metalness: from.metalness }); m.name = 'chamsari_life/' + from.name; made.add(m);
      m.map = from.map; m.normalMap = from.normalMap; m.normalScale.copy(from.normalScale); m.roughnessMap = from.roughnessMap; m.metalnessMap = from.metalnessMap; m.aoMap = from.aoMap;
      for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 8;
      const share = wet.mul(smoothstep(-0.2, 0.8, (normalWorldGeometry as N).y).mul(0.7).add(0.3)) as N, glow = (attribute('aGlow', 'vec4') as N).x as N;
      m.colorNode = (materialColor as N).mul(mix(float(1), float(0.8), share)); m.roughnessNode = mix(materialRoughness as N, float(0.22), share.mul(0.75));
      m.emissiveNode = (materialColor as N).mul(glow).mul(night).mul(LIT); return m;
    },
    /** Poured concrete under upright things. */
    concrete(): MeshStandardNodeMaterial {
      const m = new MeshStandardNodeMaterial({ metalness: 0 }), p = positionWorld as N; m.name = 'chamsari_life/concrete'; made.add(m);
      m.colorNode = vec3(0.36, 0.35, 0.33).mul((mx_noise_float(p.mul(30)) as N).mul(0.1).add((mx_noise_float(p.mul(2.3)) as N).mul(0.14)).add(1)).mul(mix(float(1), float(0.62), wet)); m.roughnessNode = mix(float(0.92), float(0.45), wet); return m;
    },
    update(e: EnvironmentPort): void { night.value = e.night; wet.value = e.wetness; },
    drop(m: MeshStandardNodeMaterial): void { made.delete(m); m.dispose(); },
    dispose(): void { for (const m of made) m.dispose(); made.clear(); },
  };
}
export type LifeMaterials = ReturnType<typeof createMaterials>;
