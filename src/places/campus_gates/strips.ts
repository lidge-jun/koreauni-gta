import { BufferAttribute, BufferGeometry, Group, Mesh } from 'three/webgpu';
import type { WorldQuery } from '../../contracts/world.ts';
import { toGame } from '../campus/landmark.ts';
import type { GateMaterials } from './materials.ts';
import type { GateSite } from './site.ts';

/** Corners of the bands of one surface. Heights are read from the ground of the running game, so they fit whatever the map says. */
export function stripMesh(world: Pick<WorldQuery, 'terrainHeight'>, site: GateSite, slot: string): { position: number[]; normal: number[]; uv: number[]; color: number[]; index: number[] } {
  const out = { position: [] as number[], normal: [] as number[], uv: [] as number[], color: [] as number[], index: [] as number[] };
  for (const s of site.strips) {
    if (s.slot !== slot) continue;
    const n = Math.max(1, Math.ceil(s.w / 1)), first = out.position.length / 3; let run = 0;
    s.line.forEach((p, i) => {
      const a = s.line[Math.max(0, i - 1)]!, b = s.line[Math.min(s.line.length - 1, i + 1)]!, l = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) || 1, side = [-(b[1]! - a[1]!) / l, (b[0]! - a[0]!) / l] as const; if (i) run += Math.hypot(p[0]! - s.line[i - 1]![0]!, p[1]! - s.line[i - 1]![1]!);
      for (let k = 0; k <= n; k++) {
        const d = s.w * (k / n - 0.5), x = p[0]! + side[0] * d, z = p[1]! + side[1] * d, [gx, gz] = toGame(site, x, z), e = 0.4, h = world.terrainHeight(gx, gz), nx = world.terrainHeight(gx - e, gz) - world.terrainHeight(gx + e, gz), nz = world.terrainHeight(gx, gz - e) - world.terrainHeight(gx, gz + e), m = Math.hypot(nx, 2 * e, nz);
        // Between two corners the ground can bulge a little; the lift covers that.
        out.position.push(gx - site.origin[0]!, h + s.lift - site.origin[1]!, gz - site.origin[2]!); out.normal.push(nx / m, (2 * e) / m, nz / m); out.uv.push(run, d); out.color.push(s.c[0]!, s.c[1]!, s.c[2]!, 1);
        if (i && k) { const q = first + i * (n + 1) + k; out.index.push(q - 1, q, q - n - 1, q - 1, q - n - 1, q - n - 2); }
      }
    });
  }
  // Faces look up, whichever way the line runs.
  for (let i = 0; i < out.index.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => out.index[i + k]! * 3) as [number, number, number], P = out.position, up = (P[b + 2]! - P[a + 2]!) * (P[c]! - P[a]!) - (P[b]! - P[a]!) * (P[c + 2]! - P[a + 2]!); if (up < 0) [out.index[i + 1], out.index[i + 2]] = [out.index[i + 2]!, out.index[i + 1]!]; }
  return out;
}
export function createStrips(world: WorldQuery, site: GateSite, mats: GateMaterials): Group | null {
  if (!site.strips.length) return null;
  const g = new Group(); g.name = 'campus_gates ' + site.id + ' ground'; g.position.set(site.origin[0]!, site.origin[1]!, site.origin[2]!);
  for (const slot of new Set(site.strips.map((s) => s.slot))) {
    const d = stripMesh(world, site, slot), b = new BufferGeometry(); b.setAttribute('position', new BufferAttribute(new Float32Array(d.position), 3)); b.setAttribute('normal', new BufferAttribute(new Float32Array(d.normal), 3)); b.setAttribute('uv', new BufferAttribute(new Float32Array(d.uv), 2)); b.setAttribute('color', new BufferAttribute(new Uint8Array(d.color.map((v) => Math.round(Math.sqrt(Math.min(1, v)) * 255))), 4, true)); b.setIndex(d.index);
    const m = new Mesh(b, mats.outside(slot)); m.name = slot; m.receiveShadow = true; m.renderOrder = slot === 'paint' || slot === 'tactile' ? 1 : 0; m.matrixAutoUpdate = false; g.add(m);
  }
  g.visible = false; g.updateMatrixWorld(true); g.matrixAutoUpdate = false; return g;
}
