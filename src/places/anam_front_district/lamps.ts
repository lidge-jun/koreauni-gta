import { Group, PointLight } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';

/** Lights that burn at once. The renderer sorts lights into clusters, and a fixed number keeps every shader as it is. */
export const LAMPS = 6;
/** Metres from the camera within which a sign lights the street, the same for lamps in rooms, and metres a sign has to be nearer to take the light of another. */
const SIGHT = 60, ROOM = 14, EDGE = 3;
export interface Spot { x: number; y: number; z: number; colour: number; power: number; reach: number; /** burns by day too: lamps in rooms, for the people in them */ always?: boolean }
/** Light that signs, stalls and shelters throw on the pavement and on people passing by. The nearest ones get it. */
export function createLamps(s: Services, spots: readonly Spot[]) {
  const root = new Group(), pool = Array.from({ length: LAMPS }, () => { const l = new PointLight(0xffffff, 0, 1, 1.7); l.position.set(0, -999, 0); root.add(l); return l; }), held: (Spot | null)[] = pool.map(() => null), next: (Spot | null)[] = pool.map(() => null); root.name = 'anam_front_district lamps'; s.scene.add(root);
  return {
    pool,
    update(x: number, z: number, night: number, dt: number): void {
      const want = new Set(spots.filter((q) => q.always || night > 0.02).map((q) => ({ q, d: Math.hypot(q.x - x, q.z - z) - (next.includes(q) ? EDGE : 0) })).filter((e) => e.d < (e.q.always ? ROOM : SIGHT)).sort((a, b) => a.d - b.d).slice(0, LAMPS).map((e) => e.q));
      next.forEach((q, i) => { if (q && want.has(q)) want.delete(q); else next[i] = null; }); const rest = [...want]; next.forEach((q, i) => { if (!q) next[i] = rest.shift() ?? null; });
      pool.forEach((l, i) => {
        // A light goes out before it moves to another sign.
        const q = next[i]!, same = held[i] === q, goal = q && same ? q.power * (q.always ? 1 : night) : 0; l.intensity += (goal - l.intensity) * (1 - Math.exp(-dt / 0.2)); if (goal === 0 && l.intensity < 0.05) l.intensity = 0;
        if (!same && l.intensity === 0) { held[i] = q; if (q) { l.position.set(q.x, q.y, q.z); l.color.set(q.colour); l.distance = q.reach; l.updateMatrixWorld(); } }
      });
    },
    dispose(): void { s.scene.remove(root); for (const l of pool) l.dispose(); },
  };
}
