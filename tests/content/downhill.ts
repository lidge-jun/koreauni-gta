/** Ways that go down all the way, for things on wheels: node tests/content/downhill.ts x,z,reach,length. Prints from, to, drop, the largest rise on the way and how straight it is. */
import { world } from '../world/load.ts';

const [x, z, reach, want] = process.argv[2].split(',').map(Number), spots: { x: number; z: number; y: number }[] = [], out: { text: string; score: number }[] = [];
for (let a = x - reach; a <= x + reach; a += 8) for (let b = z - reach; b <= z + reach; b += 8) { const r = world.nearestRoad(a, b, { maxDistance: 6 }); if (!r || r.kind === 'steps' || world.buildingAt(r.point.x, r.point.z)) continue; const g = world.ground(r.point.x, r.point.z); if (g && !spots.some((s) => Math.hypot(s.x - r.point.x, s.z - r.point.z) < 4)) spots.push({ x: r.point.x, z: r.point.z, y: g.y }); }
for (const p of spots) for (const q of spots) {
  const straight = Math.hypot(p.x - q.x, p.z - q.z); if (straight < want * 0.7 || straight > want || p.y - q.y < 2) continue;
  const way = world.route({ x: p.x, y: 0, z: p.z }, { x: q.x, y: 0, z: q.z }, 'walk'); if (!way) continue;
  let long = 0, low = p.y, rise = 0, steep = 0;
  for (let i = 1; i < way.length; i++) { const a = way[i - 1], b = way[i], l = Math.hypot(b.x - a.x, b.z - a.z); long += l; for (let k = 1; k <= Math.ceil(l / 2); k++) { const t = k / Math.ceil(l / 2), g = world.ground(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t); if (!g) { rise = 99; continue; } rise = Math.max(rise, g.y - low); steep = Math.max(steep, low - g.y); low = Math.min(low, g.y); } }
  if (rise > 0.4 || steep > 1.2 || long > straight * 1.15) continue;
  out.push({ text: [p.x.toFixed(0) + ',' + p.z.toFixed(0), '->', q.x.toFixed(0) + ',' + q.z.toFixed(0), 'metres', long.toFixed(0), 'drop', (p.y - q.y).toFixed(1), 'rise', rise.toFixed(2)].join(' '), score: (p.y - q.y) / long - rise / 10 });
}
for (const o of out.sort((a, b) => b.score - a.score).slice(0, 14)) console.log(o.text);
