import { Group, PointLight, Vector3 } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';

/** Lights that burn at once. The renderer sorts lights into clusters, and a fixed number keeps every shader as it is. */
export const LAMPS = 10;
/** Metres from the camera within which a sign lights the street, and metres a sign has to be nearer to take the light of another. */
const SIGHT = 60, EDGE = 3;
export interface Spot { x: number; y: number; z: number; colour: number; power: number; reach: number; /** burns by day as well, for rooms */ always?: boolean }
/** Light that signs, windows and lamps throw on the pavement and on people passing by. */
export function createLamps(s: Services, spots: readonly Spot[]) {
  const root = new Group(), pool = Array.from({ length: LAMPS }, () => { const l = new PointLight(0xffffff, 0, 1, 1.7); l.position.set(0, -999, 0); root.add(l); return l; }), held: (Spot | null)[] = pool.map(() => null), next: (Spot | null)[] = pool.map(() => null); root.name = 'beophu_district lamps'; s.scene.add(root); void Vector3;
  return {
    pool, get lit(): number { return pool.filter((l) => l.intensity > 0).length; },
    update(x: number, z: number, night: number, dt: number): void {
      const far = (q: Spot): number => Math.hypot(q.x - x, q.z - z), strength = (q: Spot): number => (q.always ? Math.max(0.6, night) : night), want = new Set(spots.filter((q) => strength(q) > 0.02).map((q) => ({ q, d: far(q) - (next.includes(q) ? EDGE : 0) })).filter((e) => e.d < SIGHT).sort((a, b) => a.d - b.d).slice(0, LAMPS).map((e) => e.q));
      next.forEach((q, i) => { if (q && want.has(q)) want.delete(q); else next[i] = null; }); const rest = [...want]; next.forEach((q, i) => { if (!q) next[i] = rest.shift() ?? null; });
      pool.forEach((l, i) => {
        // A light goes out before it moves to another sign.
        const q = next[i]!, same = held[i] === q, goal = q && same ? q.power * strength(q) : 0; l.intensity += (goal - l.intensity) * (1 - Math.exp(-dt / 0.2)); if (goal === 0 && l.intensity < 0.05) l.intensity = 0;
        if (!same && l.intensity === 0) { held[i] = q; if (q) { l.position.set(q.x, q.y, q.z); l.color.set(q.colour); l.distance = q.reach; l.updateMatrixWorld(); } }
      });
    },
    dispose(): void { s.scene.remove(root); for (const l of pool) l.dispose(); },
  };
}
