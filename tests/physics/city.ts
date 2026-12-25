import { readFileSync } from 'node:fs';
import type { Vec3 } from '../../src/contracts/math.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';

/** The real map. */
export function cityWorld(): WorldQuery {
  const root = new URL('../../public/data/', import.meta.url), nav = readFileSync(new URL('nav.bin', root));
  return createWorld(JSON.parse(readFileSync(new URL('world.json', root), 'utf8')) as WorldFile, nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength) as ArrayBuffer);
}
export interface Stretch { name: string; a: Vec3; b: Vec3; length: number; yaw: number; width: number }
/** Straight pieces of drivable road at ground level, longest first. */
export function straights(w: WorldQuery, min: number): Stretch[] {
  const out: Stretch[] = [];
  for (const r of w.roads) {
    if (r.tunnel || r.bridge || !/^(primary|secondary|tertiary|residential|unclassified)$/.test(r.kind)) continue;
    const p = r.points; let i = 0;
    while (i < p.length - 1) {
      let j = i + 1;
      const yaw = Math.atan2(-(p[j].x - p[i].x), -(p[j].z - p[i].z));
      while (j + 1 < p.length) { const d = Math.atan2(-(p[j + 1].x - p[i].x), -(p[j + 1].z - p[i].z)) - yaw; if (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) > 0.03) break; j++; }
      const length = Math.hypot(p[j].x - p[i].x, p[j].z - p[i].z);
      if (length >= min) out.push({ name: `${r.name ?? r.kind} ${r.id}`, a: p[i], b: p[j], length, yaw: Math.atan2(-(p[j].x - p[i].x), -(p[j].z - p[i].z)), width: r.width });
      i = j;
    }
  }
  return out.sort((x, y) => y.length - x.length);
}
