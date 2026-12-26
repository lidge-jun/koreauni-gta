import { Group, PointLight, Vector3 } from 'three/webgpu';
import type { Object3D, PerspectiveCamera, Scene } from 'three/webgpu';

/** One lamp as the city records it: see Lamp in src/city/core/geo.ts. */
export interface LampRecord { x: number; y: number; z: number; colour: readonly [number, number, number]; /** candela */ intensity: number; /** metres */ range: number; kind: 'interior' | 'sign' | 'street' | 'spot' }
const scores: number[] = [];
/** Lamps that matter most from here: bright and near first. out: filled anew when given, so a drive makes no garbage. Pure otherwise, so tests can check it. */
export function rank(lamps: readonly LampRecord[], x: number, y: number, z: number, fx: number, fz: number, limit: number, reach: number, out: LampRecord[] = []): LampRecord[] {
  out.length = 0; if (!(limit >= 1)) return out;
  for (const l of lamps) {
    const dx = l.x - x, dy = l.y - y, dz = l.z - z, d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (d > reach + l.range) continue;
    // Lamps behind the viewer count only while their light still reaches the picture.
    const ahead = d < l.range + 6 || (dx * fx + dz * fz) / d > -0.2; if (!ahead) continue;
    // Among equals the first one stays in front.
    const score = l.intensity / (25 + d * d); if (!(score >= 0)) continue; let i = out.length; if (i >= limit) { if (!(score > scores[i - 1]!)) continue; i--; } for (; i > 0 && score > scores[i - 1]!; i--) { out[i] = out[i - 1]!; scores[i] = scores[i - 1]!; } out[i] = l; scores[i] = score;
  }
  return out;
}
/** Below this share of night no lamp is lit. */
const DUSK = 0.01;
/** Real lights for street lamps and signs of streets whose light is not baked. A fixed pool keeps the shaders unchanged. */
export class Lamps {
  private readonly pool: PointLight[]; private readonly root = new Group(); private known: LampRecord[] = []; private readonly at = new Vector3(1e9, 0, 0); private readonly chosen: (LampRecord | null)[]; private readonly dir = new Vector3(); private readonly look = new Vector3();
  /** the chunks behind known: two entries for each, its id and whether it is baked */ private readonly chunks: number[] = []; private readonly best: LampRecord[] = []; private readonly want = new Set<LampRecord>(); private night = 0; private on = false;
  constructor(scene: Scene, count: number) {
    this.root.name = 'street lamps'; this.pool = Array.from({ length: count }, () => { const l = new PointLight(0xffffff, 0, 1, 2); l.position.set(0, -999, 0); this.root.add(l); return l; }); this.chosen = this.pool.map(() => null); scene.add(this.root);
  }
  /** groups: loaded city chunks. isBaked: their lamps are already in the light maps. */
  update(groups: readonly Object3D[], isBaked: (g: Object3D) => boolean, camera: PerspectiveCamera, night: number, dt: number): void {
    if (night >= 0) this.night = Math.min(1, night); const step = dt > 0 ? dt : 0, on = this.night > DUSK, p = camera.position; camera.getWorldDirection(this.dir);
    if (this.moved(groups, isBaked)) { this.known = groups.filter((g) => !isBaked(g)).flatMap((g) => (g.userData.lamps as LampRecord[] | undefined ?? []).filter((l) => l.kind !== 'interior')); this.at.x = 1e9; }
    // Dusk also falls on someone who stands still. A camera that is nowhere for a frame leaves the choice as it was.
    if (Number.isFinite(p.x + p.y + p.z + this.dir.x + this.dir.y + this.dir.z) && (on !== this.on || this.at.distanceTo(p) > 3 || this.look.dot(this.dir) < 0.94)) { this.on = on; this.at.copy(p); this.look.copy(this.dir); this.choose(); }
    for (let i = 0; i < this.pool.length; i++) {
      const l = this.pool[i]!, c = this.chosen[i]!; let goal = c ? c.intensity * this.night * GAIN[c.kind] : 0; if (!(goal >= 0)) goal = 0;
      if (c && l.userData.lamp !== c) { if (l.intensity > 0.02) { l.intensity *= Math.exp(-step / 0.06); continue; } l.userData.lamp = c; l.position.set(c.x, c.y, c.z); l.color.setRGB(c.colour[0], c.colour[1], c.colour[2]); l.distance = c.range; l.intensity = 0; l.updateMatrixWorld(); }
      l.intensity += (goal - l.intensity) * (1 - Math.exp(-step / 0.25)); if (goal === 0 && l.intensity < 0.01) l.intensity = 0;
    }
  }
  /** Whether other chunks are loaded or baked than in the last frame. */
  private moved(groups: readonly Object3D[], isBaked: (g: Object3D) => boolean): boolean {
    const c = this.chunks; let other = c.length !== groups.length * 2; c.length = groups.length * 2;
    for (let i = 0; i < groups.length; i++) { const g = groups[i]!, baked = isBaked(g) ? 1 : 0; if (c[i * 2] !== g.id || c[i * 2 + 1] !== baked) { other = true; c[i * 2] = g.id; c[i * 2 + 1] = baked; } }
    return other;
  }
  /** Lamps that stay keep their light, so nothing jumps while walking. The others take the free places. */
  private choose(): void {
    const { chosen, want, best, at, look } = this; want.clear(); if (this.on) for (const l of rank(this.known, at.x, at.y, at.z, look.x, look.z, this.pool.length, 110, best)) want.add(l); else best.length = 0;
    for (let i = 0; i < chosen.length; i++) if (!want.delete(chosen[i]!)) chosen[i] = null;
    let free = 0; for (const l of want) { while (chosen[free]) free++; chosen[free] = l; } want.clear();
  }
  get lit(): number { return this.pool.filter((l) => l.intensity > 0).length; }
  dispose(): void { this.root.removeFromParent(); for (const l of this.pool) l.dispose(); }
}
export const GAIN = { interior: 0, sign: 0.6, street: 0.8, spot: 1 } as const;
