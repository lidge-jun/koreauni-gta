/** Lets the player walk every flight of steps up and down with the real physics and lists where it stops: node tests/city/stairs.mjs [part/parts] */
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { buildStairs } from '../../src/city/ground/markings.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { loadIndex, loadWorld } from './helpers.ts';
import { rig, STILL } from '../physics/fixture.ts';
const [part, parts] = (process.argv[2] ?? '1/1').split('/').map(Number), world = loadWorld(), ix = loadIndex(world), flights = [];
for (const r of ix.data.roads) { if (r.kind !== 'steps' || r.tunnel) continue; for (let i = 1; i < r.points.length; i++) { const p = r.points[i - 1], q = r.points[i]; if (Math.hypot(q.x - p.x, q.z - p.z) >= 0.2) flights.push({ id: r.id, i, pts: r.points, key: chunkOf((p.x + q.x) / 2, (p.z + q.z) / 2) }); } }
// One walk per street of steps: all its flights in a row, from 1.5 m before the first to 1 m past the last, both ways.
const streets = [...new Map(flights.map((f) => [f.pts, f])).values()].filter((_, k) => k % parts === part - 1), bad = []; let walks = 0;
for (const f of streets) {
  const w = await rig(world), me = w.entities.playerId, c = w.physics.createCharacter(me, { x: f.pts[0].x, y: world.terrainHeight(f.pts[0].x, f.pts[0].z) + 0.1, z: f.pts[0].z }, 0), e = w.entities.get(me), keys = new Set(), meshes = []; for (const p of f.pts) for (const [dx, dz] of [[0, 0], [9, 0], [-9, 0], [0, 9], [0, -9]]) keys.add(chunkOf(p.x + dx, p.z + dz));
  for (const key of keys) { const [cx, cz] = key.split('_').map(Number), b = new Builder(chunkOrigin(ix, cx, cz), true), walk = { vertices: [], indices: [] }; buildGround(ix, cx, cz, b, NEAR, walk); const only = { vertices: [], indices: [] }; buildStairs(ix, key, new Builder(chunkOrigin(ix, cx, cz), true), only); meshes.push(only); buildStairs(ix, key, b, walk); if (walk.indices.length) w.physics.addStatic('city ' + key, { shape: 'trimesh', vertices: new Float32Array(walk.vertices), indices: new Uint32Array(walk.indices) }, { x: 0, y: 0, z: 0 }, 0, 'sidewalk'); }
  /** Height of the steps at a place, or -Infinity. */
  const steps = (x, z) => { let y = -Infinity; for (const m of meshes) for (let i = 0; i < m.indices.length; i += 3) { const [a, b, q] = [0, 1, 2].map((k) => m.indices[i + k] * 3), v = m.vertices, d = (v[b + 2] - v[q + 2]) * (v[a] - v[q]) + (v[q] - v[b]) * (v[a + 2] - v[q + 2]); if (Math.abs(d) < 1e-9) continue; const s = ((v[b + 2] - v[q + 2]) * (x - v[q]) + (v[q] - v[b]) * (z - v[q + 2])) / d, t = ((v[q + 2] - v[a + 2]) * (x - v[q]) + (v[a] - v[q]) * (z - v[q + 2])) / d; if (s >= 0 && t >= 0 && s + t <= 1) y = Math.max(y, v[a + 1] * s + v[b + 1] * t + v[q + 1] * (1 - s - t)); } return y; };
  for (const pts of [f.pts, [...f.pts].reverse()]) {
    walks++; const out = (a, b, d) => { const l = Math.hypot(a.x - b.x, a.z - b.z) || 1; return { x: a.x + (a.x - b.x) / l * d, z: a.z + (a.z - b.z) / l * d }; }, beyond = out(pts.at(-1), pts.at(-2), 1), path = ix.buildingAt(beyond.x, beyond.z) ? [...pts] : [...pts, beyond], open = (d) => { const q = out(pts[0], pts[1], d); return !ix.buildingAt(q.x, q.z) && steps(q.x, q.z) === -Infinity ? q : null; };
    // Starts on the ground beyond the last step, on this side of any house. Where there is no such place, the path begins on another flight and so does the player.
    const joins = flights.some((q) => { if (q.pts === f.pts) return false; const a = q.pts[q.i - 1], b = q.pts[q.i], l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2, t = Math.max(0, Math.min(1, ((pts[0].x - a.x) * (b.x - a.x) + (pts[0].z - a.z) * (b.z - a.z)) / l2)); return Math.hypot(a.x + (b.x - a.x) * t - pts[0].x, a.z + (b.z - a.z) * t - pts[0].z) < 0.8; });
    let from = null; if (!joins) for (let d = 1; d < 7 && !from; d += 0.5) { const q = out(pts[0], pts[1], d); if (ix.buildingAt(q.x, q.z)) break; from = open(d); } from ??= pts[0]; const g = Math.max(world.ground(from.x, from.z)?.y ?? world.terrainHeight(from.x, from.z), steps(from.x, from.z));
    c.teleport({ x: from.x, y: g + 0.1, z: from.z }, 0); let k = 0, best = Infinity, still = 0;
    for (let t = 0; t < 60 * 120 && k < path.length; t++) { const dx = path[k].x - e.position.x, dz = path[k].z - e.position.z, d = Math.hypot(dx, dz); if (d < 0.35) { k++; best = Infinity; still = 0; continue; } if (d < best - 0.05) { best = d; still = 0; } else if (++still > 90) break; c.setInput({ ...STILL, moveX: dx / d, moveZ: dz / d }); w.step(1); }
    c.setInput(STILL); if (k < path.length) bad.push({ id: f.id, chunk: chunkOf(e.position.x, e.position.z), at: [+e.position.x.toFixed(1), +e.position.y.toFixed(2), +e.position.z.toFixed(1)], leg: k + '/' + path.length, up: ix.height(pts[0].x, pts[0].z) < ix.height(pts.at(-1).x, pts.at(-1).z), ground: +ix.height(e.position.x, e.position.z).toFixed(2), wall: ix.buildingAt(path[k].x, path[k].z)?.info.id ?? null });
  }
}
console.log(JSON.stringify({ streets: streets.length, flights: flights.length, walks, stopped: bad.length, once: new Set(bad.map((b) => b.id)).size })); for (const b of bad) console.log(JSON.stringify(b));
