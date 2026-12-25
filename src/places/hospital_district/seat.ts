import type { WorldQuery } from '../../contracts/world.ts';
import { placeSite } from '../medice/layout.ts';
import type { SiteMeta } from '../medice/layout.ts';
import { toWorld } from '../medice/ground.ts';
import type { PropKind, PropSpot } from './types.ts';

type World = Pick<WorldQuery, 'ground' | 'terrainHeight'>;
/** A surface that another place has built over the terrain. Null beside it. */
export type Overlay = (x: number, z: number) => number | null;
/** A place may have put a floor over the terrain. It counts when it lies less than this above it. */
const OVER = 3.4;

/** The ramp of the emergency room as places/medice draws it. Its entries in the floor list are steps of up to 20 cm, the ramp itself is smooth. */
export function mediceRamp(world: Pick<WorldQuery, 'terrainHeight'>, meta: SiteMeta): Overlay {
  const { frame, aprons } = placeSite(world, meta), tris: number[][] = [];
  for (const { strip } of aprons) for (let i = 0; i < strip.idx.length; i += 3) { const t = [0, 1, 2].flatMap((k) => { const v = strip.idx[i + k]! * 3, [x, z] = toWorld(frame, strip.pos[v]!, strip.pos[v + 2]!); return [x, frame.y + strip.pos[v + 1]!, z]; }); if (strip.nor[strip.idx[i]! * 3 + 1]! > 0.3) tris.push(t); }
  return (x, z) => {
    let best: number | null = null;
    for (const t of tris) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = t as [number, number, number, number, number, number, number, number, number], d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(d) < 1e-9) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, w = 1 - u - v; if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
      const y = u * ay + v * by + w * cy; if (best === null || y > best) best = y;
    }
    return best;
  };
}
/** Ground that a thing stands on out of doors: terrain, a floor that a place has laid over it, or the ramp. */
export const groundAt = (world: World, x: number, z: number, over: Overlay | null = null): number => { const r = over?.(x, z) ?? null; if (r !== null) return r; const t = world.terrainHeight(x, z); return Math.max(t, world.ground(x, z, t + OVER)?.y ?? t); };
export const turned = (q: Pick<PropSpot, 'x' | 'z' | 'yaw'>, x: number, z: number): [number, number] => { const c = Math.cos(q.yaw), s = Math.sin(q.yaw); return [q.x + x * c + z * s, q.z - x * s + z * c]; };
/** Corners, edge middles and middle of what touches the ground, in game coordinates. */
export function contacts(q: PropSpot, k: PropKind): [number, number][] {
  const [w, d] = k.foot as [number, number]; if (k.seat === 'posts') return [turned(q, -w, 0), turned(q, w, 0)];
  return [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => turned(q, i * w, j * d)));
}
/** Height of the foot point. */
export function seat(world: World, q: PropSpot, k: PropKind, over: Overlay | null = null): number {
  if (k.seat === 'centre') return groundAt(world, q.x, q.z, over);
  return Math.max(...contacts(q, k).map(([x, z]) => groundAt(world, x, z, over)));
}
