/** The way between story missions, in the order of the story: every stretch longer than 40 s on foot on which nothing starts by itself or can be started. */
import { world } from '../world/load.ts';
import { missionOf, Progress } from './flow.ts';
import { load } from './load.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';

/** Metres a second on foot, and the longest empty stretch in seconds. */
export const WALK = 4.6, EMPTY = 40;
export interface Leg { id: string; metres: number; longest: number; gap: readonly [number, number][]; met: string[] }
export function legs(): Leg[] {
  const all = load(), p = new Progress(all), used = new Set<string>(), out: Leg[] = []; let from: readonly [number, number] = [126, -165];
  const at = (m: Mission, q: unknown): readonly [number, number] | null => (Array.isArray(q) ? (q as unknown as [number, number]) : typeof q !== 'string' ? null : q.startsWith('@') ? m.places?.[q.slice(1)] ?? null : m.cast?.[q] ? at(m, m.cast[q].at) : null);
  for (;;) {
    const open = p.open(), next = open.find((d) => d.id.startsWith('story.')); if (!next) return out;
    const m = missionOf(next)!, to = at(m, m.at) ?? from, way = world.route({ x: from[0], y: 0, z: from[1] }, { x: to[0], y: 0, z: to[1] }, 'walk') ?? [], line: [number, number][] = [];
    for (let i = 1; i < way.length; i++) { const a = way[i - 1], b = way[i], n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 5)); for (let k = 0; k < n; k++) line.push([a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n]); }
    // Each event is met once, on the first way that passes it while it is open. Things that need an hour or rain do not count.
    const events = open.map((d) => ({ id: d.id, m: missionOf(d) })).filter((e) => e.m?.auto && e.m.at && !used.has(e.id) && !/"(clock|weather|night|held)"/.test(JSON.stringify(e.m.when ?? {})));
    let run = 0, longest = 0, start = 0, gap: [number, number][] = []; const met: string[] = [];
    line.forEach((q, i) => {
      if (i) run += Math.hypot(q[0] - line[i - 1][0], q[1] - line[i - 1][1]); if (run > longest) { longest = run; gap = line.slice(start, i + 1); }
      const e = events.find((x) => { const a = at(x.m!, x.m!.at)!; return !used.has(x.id) && Math.hypot(a[0] - q[0], a[1] - q[1]) < (x.m!.radius ?? 10); });
      if (e) { used.add(e.id); met.push(e.id); p.finish(e.id); run = 0; start = i; }
    });
    out.push({ id: m.id, metres: Math.round(line.length * 5), longest: Math.round(longest / WALK), gap: gap.filter((_q, i) => i % 6 === 0).map(([x, z]) => [Math.round(x), Math.round(z)]), met });
    let e: readonly [number, number] = to; for (const s of m.steps) { for (const a of s.enter ?? []) if (a.place) e = at(m, (a.place as { to: unknown }).to) ?? e; e = at(m, s.to) ?? e; } from = e; p.finish(next.id);
  }
}
if (process.argv[1]?.endsWith('legs.ts')) for (const l of legs()) console.log(l.id, l.metres + ' m, longest empty ' + l.longest + ' s', l.met.join(' ') || '-', l.longest > EMPTY ? JSON.stringify(l.gap) : '');
