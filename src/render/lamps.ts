import { Color, Group, PointLight, Vector3 } from 'three/webgpu';
import type { Object3D, PerspectiveCamera, Scene } from 'three/webgpu';

/** One lamp as the city records it: see Lamp in src/city/core/geo.ts. */
export interface LampRecord { x: number; y: number; z: number; colour: readonly [number, number, number]; /** candela */ intensity: number; /** metres */ range: number; kind: 'interior' | 'sign' | 'street' | 'spot' }
export interface Slot { lamp: LampRecord; score: number }
/** Lamps that matter most from here: bright and near first. Pure, so tests can check it. */
export function rank(lamps: readonly LampRecord[], x: number, y: number, z: number, fx: number, fz: number, limit: number, reach: number): LampRecord[] {
  const out: Slot[] = [];
  for (const l of lamps) {
    const dx = l.x - x, dy = l.y - y, dz = l.z - z, d = Math.hypot(dx, dy, dz); if (d > reach + l.range) continue;
    // Lamps behind the viewer count only while their light still reaches the picture.
    const ahead = d < l.range + 6 || (dx * fx + dz * fz) / d > -0.2; if (!ahead) continue; out.push({ lamp: l, score: l.intensity / (25 + d * d) });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.lamp);
}
/** Real lights for street lamps and signs of streets whose light is not baked. A fixed pool keeps the shaders unchanged. */
export class Lamps {
  private readonly pool: PointLight[]; private readonly root = new Group(); private known: LampRecord[] = []; private chunks = ''; private at = new Vector3(1e9, 0, 0); private chosen: (LampRecord | null)[]; private readonly dir = new Vector3(); private look = new Vector3();
  constructor(scene: Scene, count: number) {
    this.root.name = 'street lamps'; this.pool = Array.from({ length: count }, () => { const l = new PointLight(0xffffff, 0, 1, 2); l.position.set(0, -999, 0); this.root.add(l); return l; }); this.chosen = this.pool.map(() => null); scene.add(this.root);
  }
  /** groups: loaded city chunks. isBaked: their lamps are already in the light maps. */
  update(groups: readonly Object3D[], isBaked: (g: Object3D) => boolean, camera: PerspectiveCamera, night: number, dt: number): void {
    const key = groups.map((g) => g.name + g.id + isBaked(g)).join();
    if (key !== this.chunks) { this.chunks = key; this.known = groups.filter((g) => !isBaked(g)).flatMap((g) => (g.userData.lamps as LampRecord[] | undefined ?? []).filter((l) => l.kind !== 'interior')); this.at.x = 1e9; }
    camera.getWorldDirection(this.dir);
    if (this.at.distanceTo(camera.position) > 3 || this.look.dot(this.dir) < 0.94) {
      this.at.copy(camera.position); this.look.copy(this.dir); const p = camera.position, want = new Set(night > 0.01 ? rank(this.known, p.x, p.y, p.z, this.dir.x, this.dir.z, this.pool.length, 110) : []);
      // Lamps that stay keep their light, so nothing jumps while walking.
      this.chosen = this.chosen.map((c) => { if (c && want.has(c)) { want.delete(c); return c; } return null; }); const rest = [...want]; this.chosen = this.chosen.map((c) => c ?? rest.pop() ?? null);
    }
    this.pool.forEach((l, i) => {
      const c = this.chosen[i], same = c !== null && l.userData.lamp === c, goal = c ? c.intensity * night * GAIN[c.kind] : 0;
      if (c && !same) { if (l.intensity > 0.02) { l.intensity *= Math.exp(-dt / 0.06); return; } l.userData.lamp = c; l.position.set(c.x, c.y, c.z); l.color.copy(new Color().setRGB(...c.colour)); l.distance = c.range; l.intensity = 0; l.updateMatrixWorld(); }
      l.intensity += (goal - l.intensity) * (1 - Math.exp(-dt / 0.25)); if (!c && l.intensity < 0.01) l.intensity = 0;
    });
  }
  get lit(): number { return this.pool.filter((l) => l.intensity > 0).length; }
  dispose(): void { this.root.removeFromParent(); for (const l of this.pool) l.dispose(); }
}
export const GAIN = { interior: 0, sign: 0.6, street: 0.8, spot: 1 } as const;
